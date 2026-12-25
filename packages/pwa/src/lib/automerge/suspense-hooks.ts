import { watchRestores } from "#src/lib/restoreConflicts.ts";
import type { PartyExpenseChunk } from "#src/models/party.ts";
import {
  interpretAsDocumentId,
  type AnyDocumentId,
  type Doc,
  type DocHandle,
  type Repo,
} from "@automerge/automerge-repo/slim";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { use, useSyncExternalStore } from "react";
import { createCache, STATUS_RESOLVED, type Cache } from "@trizum/react-suspense-cache";

// TODO: These retry and delay stuff should be moved to the trizum SDK in the future, suspense hooks
// should be simpler
interface RetryOptions {
  /** Maximum number of retry attempts. Default: 5 */
  maxAttempts?: number;
  /** Base delay in milliseconds. Default: 100 */
  baseDelay?: number;
  /** Maximum delay in milliseconds. Default: 10000 */
  maxDelay?: number;
  /** Jitter factor (0-1) to randomize delays. Default: 0.1 */
  jitter?: number;
  /** Timeout per attempt in milliseconds. Default: 3000 */
  timeout?: number;
}

class RetryAbortedError extends Error {
  constructor() {
    super("Retry aborted");
    this.name = "RetryAbortedError";
  }
}

class MaxRetriesExceededError extends Error {
  readonly lastError: unknown;
  constructor(attempts: number, cause: unknown) {
    super(`Max retries exceeded after ${attempts} attempts`, { cause });
    this.lastError = cause;
    this.name = "MaxRetriesExceededError";
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RetryAbortedError());

      return;
    }

    const timeoutId = setTimeout(resolve, ms);

    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timeoutId);
        reject(new RetryAbortedError());
      },
      { once: true },
    );
  });
}

function calculateBackoffDelay(
  attempt: number,
  baseDelay: number,
  maxDelay: number,
  jitter: number,
): number {
  // Exponential backoff: baseDelay * 2^attempt
  const exponentialDelay = baseDelay * Math.pow(2, attempt);
  const clampedDelay = Math.min(exponentialDelay, maxDelay);

  // Add jitter to prevent thundering herd
  const jitterAmount = clampedDelay * jitter * Math.random();

  return clampedDelay + jitterAmount;
}

export async function retryWithExponentialBackoff<T>(
  fn: (options: { signal: AbortSignal }) => Promise<T>,
  options: RetryOptions & { signal?: AbortSignal } = {},
): Promise<T> {
  const {
    maxAttempts = 10,
    baseDelay = 100,
    maxDelay = 10_000,
    jitter = 0.1,
    timeout = 3_000,
    signal,
  } = options;

  async function runAttempt(attempt: number): Promise<T> {
    if (signal?.aborted) {
      throw new RetryAbortedError();
    }

    try {
      // Create a child AbortController that aborts when:
      // 1. The parent signal aborts
      // 2. The timeout is reached
      const attemptController = new AbortController();
      const timeoutId = setTimeout(() => attemptController.abort(), timeout);
      const abortHandler = () => attemptController.abort();
      signal?.addEventListener("abort", abortHandler, { once: true });

      try {
        return await fn({ signal: attemptController.signal });
      } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener("abort", abortHandler);
      }
    } catch (error) {
      // Don't retry if parent signal was aborted
      if (signal?.aborted) {
        throw new RetryAbortedError();
      }

      // If this was the last attempt, throw
      if (attempt === maxAttempts - 1) {
        throw new MaxRetriesExceededError(maxAttempts, error);
      }

      // Wait before retrying
      const backoffDelay = calculateBackoffDelay(attempt, baseDelay, maxDelay, jitter);
      await delay(backoffDelay, signal);

      return runAttempt(attempt + 1);
    }
  }

  return runAttempt(0);
}

function openHandle(handle: DocHandle<{ type?: string }>) {
  if (handle.isDeleted()) {
    return undefined;
  }

  if (handle.doc()?.type === "expenseChunk") {
    // SAFETY: The persisted type discriminator identifies a party expense chunk.
    watchRestores(handle as DocHandle<PartyExpenseChunk>, (partyId) => {
      void import("../appWorker/client.ts").then(({ appWorker }) =>
        appWorker.recalculateBalances(partyId),
      );
    });
  }

  return handle;
}

/** Replaces the cached "not found" with the handle when a missing document finally arrives. */
function watchForDocument(repo: Repo, id: AnyDocumentId) {
  let handle: DocHandle<{ type?: string }> | undefined;

  try {
    handle = repo.handles[interpretAsDocumentId(id)];
  } catch {
    // A malformed ID never becomes a document.
  }

  // Deleted documents have no handle, so they stay not found.
  if (!handle) return undefined;

  if (handle.isReady()) return openHandle(handle);

  handle.once("heads-changed", () => {
    // The event fires just before the handle becomes ready.
    void handle.whenReady().then(() => {
      // An entry evicted since then is loaded again by its next reader.
      if (handleCache.getStatus(repo, id) !== STATUS_RESOLVED) return;

      handleCache.cache(openHandle(handle), repo, id);
    });
  });

  return undefined;
}

export const handleCache = createCache<[Repo, AnyDocumentId], DocHandle<unknown> | undefined>({
  async load([repo, id]) {
    try {
      const handle = await retryWithExponentialBackoff(({ signal }) => {
        return repo.find<{ type?: string }>(id, {
          signal,
          allowableStates: ["ready"],
        });
      });

      return openHandle(handle);
    } catch {
      // Every retry failed, so the document is missing for now. It can still sync later,
      // for example once a device that opened the app offline reconnects.
      return watchForDocument(repo, id);
    }
  },
  getKey: ([_, id]) => String(id),
});

const getDocumentCacheKey = ([_, id]: [Repo, AnyDocumentId]) => String(id);

export const documentCache = withLiveSubscription<[Repo, AnyDocumentId], Doc<unknown> | undefined>({
  getKey: getDocumentCacheKey,
  getCache: ({ onEviction, getKey, onUpdate }) =>
    createCache({
      async load(params, { signal }) {
        const [repo, id] = params;

        // Attaches the live updates and returns the current document.
        function follow(handle: DocHandle<unknown>) {
          function onChange() {
            onUpdate(params, handle.doc());
          }

          function onDelete() {
            onUpdate(params, undefined);
          }

          handle.on("delete", onDelete);
          handle.on("change", onChange);

          onEviction(params, () => {
            handle.off("delete", onDelete);
            handle.off("change", onChange);
          });

          return handle.doc();
        }

        const handle =
          (await handleCache.readAsync(repo, id)) ?? handleCache.getValueIfCached(repo, id);

        // Evicted while loading, so nothing would remove the listeners added below.
        if (signal.aborted) return undefined;

        if (handle) return follow(handle);

        // Document not found. Pick it up if handleCache gets hold of it later.
        const unsubscribe = handleCache.subscribe(
          (data) => {
            if (data.status !== STATUS_RESOLVED || !data.value) return;

            unsubscribe();
            onUpdate(params, follow(data.value));
          },
          repo,
          id,
        );

        onEviction(params, unsubscribe);

        return undefined;
      },
      getKey,
    }),
});

function withLiveSubscription<Params extends unknown[], Value>({
  getCache,
  getKey,
}: {
  getCache: (params: {
    onEviction: (params: Params, listener: () => void) => void;
    onUpdate: (params: Params, value: Value) => void;
    getKey: (params: Params) => string;
  }) => Cache<Params, Value>;
  getKey: (params: Params) => string;
}): Cache<Params, Value> {
  const evictionListeners = new Map<string, () => void>();

  function onEviction(params: Params, listener: () => void) {
    const key = getKey(params);
    evictionListeners.set(key, listener);

    return () => {
      evictionListeners.delete(key);
    };
  }

  const cache = getCache({ onEviction, onUpdate, getKey });

  function onUpdate(params: Params, value: Value) {
    cache.cache(value, ...params);
  }

  return {
    ...cache,
    evict: (...params) => {
      const key = getKey(params);
      const listener = evictionListeners.get(key);

      if (listener) {
        // Call the listener to remove the subscription
        listener();
      }

      return cache.evict(...params);
    },
    evictAll() {
      evictionListeners.forEach((listener) => listener());

      return cache.evictAll();
    },
  };
}

// Reuses documentCache but for multiple documents, a way to cache arrays of documents essentially
export const multipleDocumentCache = withLiveSubscription<
  [Repo, AnyDocumentId[]],
  (Doc<unknown> | undefined)[]
>({
  getCache: ({ onEviction, onUpdate, getKey }) =>
    createCache({
      async load(params) {
        const [repo, ids] = params;
        const docs = await Promise.all(ids.map((id) => documentCache.readAsync(repo, id)));

        function onChange() {
          onUpdate(
            params,
            ids.map((id) => documentCache.getValueIfCached(repo, id)),
          );
        }

        const unsubscribes = ids.map((id) => documentCache.subscribe(onChange, repo, id));

        onEviction(params, () => {
          unsubscribes.forEach((unsubscribe) => unsubscribe());
        });

        return docs;
      },
      getKey,
    }),
  getKey: ([_, ids]) => ids.join(","),
});

export function useSuspenseHandle<T>(id: AnyDocumentId): DocHandle<T> | undefined {
  const repo = useRepo();

  // Suspense cache read to ensure the handle is loaded.
  use(handleCache.readAsync(repo, id));

  // A missing document can still sync later, which replaces the cached handle.
  const handle = useSyncExternalStore(
    (change) => handleCache.subscribe(change, repo, id),
    () => handleCache.getValueIfCached(repo, id),
  );

  // SAFETY: The caller chooses T for the document ID it owns; these shared caches erase document types while preserving the matching handle/document pair.
  return handle as DocHandle<T> | undefined;
}

interface UseSuspenseDocumentOptions<IsRequired extends boolean = false> {
  required?: IsRequired;
}

export function useSuspenseDocument<T>(
  id: AnyDocumentId,
): [Doc<T> | undefined, DocHandle<T> | undefined];
export function useSuspenseDocument<
  T,
  Options extends UseSuspenseDocumentOptions<false> = UseSuspenseDocumentOptions<false>,
>(id: AnyDocumentId, options?: Options): [Doc<T> | undefined, DocHandle<T> | undefined];
export function useSuspenseDocument<
  T,
  Options extends UseSuspenseDocumentOptions<true> = UseSuspenseDocumentOptions<true>,
>(id: AnyDocumentId, options: Options): [Doc<T>, DocHandle<T>];
export function useSuspenseDocument<
  T,
  Options extends UseSuspenseDocumentOptions = UseSuspenseDocumentOptions,
>(id: AnyDocumentId, options?: Options): [Doc<T> | undefined, DocHandle<T> | undefined] {
  const repo = useRepo();
  const handle = useSuspenseHandle<T>(id);

  // Suspense cache read to ensure the document is loaded.
  use(documentCache.readAsync(repo, id));

  const doc = useSyncExternalStore(
    (change) => {
      return documentCache.subscribe(change, repo, id);
    },
    () => {
      return documentCache.getValueIfCached(repo, id);
    },
  );

  if (options?.required && !doc) {
    throw new Error(`Document not found: ${String(id)}`);
  }

  // SAFETY: The caller chooses T for the document ID it owns; these shared caches erase document types while preserving the matching handle/document pair.
  return [doc as Doc<T> | undefined, handle] as const;
}

export function useMultipleSuspenseDocument<T>(
  ids: AnyDocumentId[],
): { doc: Doc<T> | undefined; handle: DocHandle<T> }[];
export function useMultipleSuspenseDocument<
  T,
  Options extends UseSuspenseDocumentOptions<false> = UseSuspenseDocumentOptions<false>,
>(ids: AnyDocumentId[], options?: Options): { doc: Doc<T> | undefined; handle: DocHandle<T> }[];
export function useMultipleSuspenseDocument<
  T,
  Options extends UseSuspenseDocumentOptions<true> = UseSuspenseDocumentOptions<true>,
>(ids: AnyDocumentId[], options: Options): { doc: Doc<T>; handle: DocHandle<T> }[];
export function useMultipleSuspenseDocument<
  T,
  Options extends UseSuspenseDocumentOptions = UseSuspenseDocumentOptions,
>(ids: AnyDocumentId[], options?: Options): { doc: Doc<T> | undefined; handle: DocHandle<T> }[] {
  const repo = useRepo();

  use(multipleDocumentCache.readAsync(repo, ids));

  const docs = useSyncExternalStore(
    (change) => {
      return multipleDocumentCache.subscribe(change, repo, ids);
    },
    () => {
      return multipleDocumentCache.getValueIfCached(repo, ids);
    },
  );

  if (options?.required && (!docs || !docs.every((doc) => doc))) {
    throw new Error(`Document not found: ${ids.join(", ")}`);
  }

  // SAFETY: The caller chooses T for the document ID it owns; these shared caches erase document types while preserving the matching handle/document pair.
  return (docs ?? []).map((doc, index) => ({
    doc: doc as Doc<T> | undefined,
    handle: handleCache.getValueIfCached(repo, ids[index]) as DocHandle<T>,
  }));
}
