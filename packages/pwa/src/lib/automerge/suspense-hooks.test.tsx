// @vitest-environment jsdom

import {
  generateAutomergeUrl,
  parseAutomergeUrl,
  Repo,
  type DocumentId,
} from "@automerge/automerge-repo";
import { MessageChannelNetworkAdapter } from "@automerge/automerge-repo-network-messagechannel";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { RepoContext } from "./RepoContext.ts";
import {
  documentCache,
  handleCache,
  multipleDocumentCache,
  useSuspenseDocument,
} from "./suspense-hooks.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  multipleDocumentCache.evictAll();
  documentCache.evictAll();
  handleCache.evictAll();
});

function createRepo() {
  const repo = new Repo({ network: [] });
  onTestFinished(() => repo.shutdown());

  return repo;
}

/** Reads until the cache gives up on the document, without waiting out the real retries. */
async function readMissing<T>(read: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pending = read();
  await vi.advanceTimersByTimeAsync(120_000);
  const value = await pending;
  vi.useRealTimers();

  return value;
}

function connect(first: Repo, second: Repo) {
  const { port1, port2 } = new MessageChannel();
  first.networkSubsystem.addNetworkAdapter(new MessageChannelNetworkAdapter(port1));
  second.networkSubsystem.addNetworkAdapter(new MessageChannelNetworkAdapter(port2));
}

test("picks up a document that syncs after it was reported missing, and its later edits", async () => {
  const repo = createRepo();
  const peer = createRepo();
  const source = peer.create({ name: "Trip" });
  const id = source.documentId;

  expect(await readMissing(() => multipleDocumentCache.readAsync(repo, [id]))).toEqual([undefined]);
  expect(await handleCache.readAsync(repo, id)).toBeUndefined();

  const onChange = vi.fn<() => void>();
  onTestFinished(documentCache.subscribe(onChange, repo, id));
  onChange.mockClear();
  connect(repo, peer);

  await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(documentCache.getValueIfCached(repo, id)).toEqual({ name: "Trip" });
  expect(multipleDocumentCache.getValueIfCached(repo, [id])).toEqual([{ name: "Trip" }]);
  expect(handleCache.getValueIfCached(repo, id)?.isReady()).toBe(true);

  source.change((doc) => {
    doc.name = "Summer trip";
  });
  await vi.waitFor(() =>
    expect(documentCache.getValueIfCached(repo, id)).toEqual({ name: "Summer trip" }),
  );

  repo.delete(id);
  expect(documentCache.getValueIfCached(repo, id)).toBeUndefined();
});

test("stops following a missing document once it is evicted", async () => {
  const repo = createRepo();
  const { documentId } = parseAutomergeUrl(generateAutomergeUrl());
  await readMissing(() => documentCache.readAsync(repo, documentId));

  documentCache.evict(repo, documentId);
  handleCache.cache(repo.create({ name: "Late" }), repo, documentId);

  expect(documentCache.getStatus(repo, documentId)).toBe("not-found");
});

test("keeps entries evicted when their document syncs later", async () => {
  const repo = createRepo();
  const peer = createRepo();
  const evictedAfterMiss = peer.create({ name: "Trip" }).documentId;
  const evictedWhileLoading = peer.create({ name: "Dinner" }).documentId;

  await readMissing(() => documentCache.readAsync(repo, evictedAfterMiss));
  documentCache.evict(repo, evictedAfterMiss);
  handleCache.evict(repo, evictedAfterMiss);

  await readMissing(async () => {
    const pending = documentCache.readAsync(repo, evictedWhileLoading);
    documentCache.evict(repo, evictedWhileLoading);
    await expect(pending).rejects.toThrow("evicted");
    await handleCache.readAsync(repo, evictedWhileLoading);
  });

  connect(repo, peer);
  await vi.waitFor(() =>
    expect(handleCache.getValueIfCached(repo, evictedWhileLoading)?.isReady()).toBe(true),
  );
  await vi.waitFor(() => expect(repo.handles[evictedAfterMiss].isReady()).toBe(true));

  expect(handleCache.getStatus(repo, evictedAfterMiss)).toBe("not-found");
  expect(documentCache.getStatus(repo, evictedAfterMiss)).toBe("not-found");
  expect(documentCache.getStatus(repo, evictedWhileLoading)).toBe("not-found");
});

test("picks up a late document that was read by its binary ID", async () => {
  const repo = createRepo();
  const peer = createRepo();
  const { binaryDocumentId } = parseAutomergeUrl(peer.create({ name: "Trip" }).url);

  expect(await readMissing(() => documentCache.readAsync(repo, binaryDocumentId))).toBeUndefined();
  connect(repo, peer);

  await vi.waitFor(() =>
    expect(documentCache.getValueIfCached(repo, binaryDocumentId)).toEqual({ name: "Trip" }),
  );
});

test("reports a malformed ID as missing", async () => {
  const repo = createRepo();
  // SAFETY: Stored party lists can hold anything; this checks a value that is not an ID.
  const id = "not-an-id" as DocumentId;

  expect(await readMissing(() => documentCache.readAsync(repo, id))).toBeUndefined();
});

function DocumentName({ id }: { id: DocumentId }) {
  const [doc, handle] = useSuspenseDocument<{ name: string }>(id);

  // Like the party card on home, which needs both.
  return doc && handle ? doc.name : "Missing";
}

test.each(["before", "after"])(
  "shows a late document to a reader mounted %s it was reported missing",
  async (mounted) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const repo = createRepo();
    const peer = createRepo();
    const { documentId } = peer.create({ name: "Trip" });
    const container = document.createElement("div");
    const root = createRoot(container);

    if (mounted === "after") await readMissing(() => documentCache.readAsync(repo, documentId));

    async function mount() {
      await act(async () =>
        root.render(
          <RepoContext value={repo}>
            <Suspense fallback="Loading">
              <DocumentName id={documentId} />
            </Suspense>
          </RepoContext>,
        ),
      );
    }

    try {
      if (mounted === "before") {
        await act(() =>
          readMissing(async () => {
            await mount();
            await documentCache.readAsync(repo, documentId);
          }),
        );
      } else {
        await mount();
      }

      expect(container.textContent).toBe("Missing");

      await act(async () => {
        connect(repo, peer);
        await vi.waitFor(() =>
          expect(documentCache.getValueIfCached(repo, documentId)).toBeDefined(),
        );
      });
      expect(container.textContent).toBe("Trip");
    } finally {
      // Before afterEach clears the caches the reader is subscribed to.
      await act(async () => root.unmount());
    }
  },
);
