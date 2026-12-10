// @vitest-environment jsdom

import {
  InMemoryProvider,
  NOOP_PROVIDER,
  OpenFeature,
  OpenFeatureEventEmitter,
  ProviderEvents,
  ProviderFatalError,
  ProviderStatus,
  StandardResolutionReasons,
  useBooleanFlagDetails,
  useFlag,
  useOpenFeatureClient,
  type EvaluationContext,
  type Provider,
} from "@openfeature/react-sdk";
import {
  StrictMode,
  Suspense,
  act,
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import type { FeatureFlagsResponse } from "#src/lib/api/featureFlagsContract.ts";
import { getFeatureFlagsSession } from "#src/lib/featureFlags/featureFlagsState.ts";
import {
  createRememberedAuthSession,
  isRememberedSessionSignedOut,
} from "#src/lib/rememberedAuthSession.ts";
import { defineFeatureFlags } from "#src/lib/featureFlags/registry.ts";
import {
  ANONYMOUS_ID_KEY,
  TrizumFeatureFlagsProvider,
  type EvaluateFeatureFlags,
  type FeatureFlagsStorage,
} from "#src/lib/featureFlags/trizumFeatureFlagsProvider.ts";
import { createFeatureFlagHooks } from "#src/hooks/useFeatureFlag.ts";
import { useFeatureFlagTargetingKey } from "#src/hooks/useFeatureFlagTargetingKey.ts";
import { FeatureFlagsBoundary } from "./FeatureFlagsProvider.tsx";

const testFlags = defineFeatureFlags({
  newBalances: { type: "boolean", defaultValue: false, description: "Boolean." },
  checkoutCopy: { type: "string", defaultValue: "control", description: "String." },
  syncBatchSize: { type: "number", defaultValue: 10, description: "Number." },
  receiptLimits: {
    type: "object",
    schema: z.object({ perMinute: z.number() }),
    defaultValue: { perMinute: 1 },
    description: "Object.",
  },
});

const { useFeatureFlag, useFeatureFlagDetails } = createFeatureFlagHooks(testFlags);

interface Commit {
  typed: boolean;
  stock: boolean;
  typedError: string | undefined;
  stockError: string | undefined;
}

/**
 * Every committed read of `newBalances`, in order, including the first commit
 * of each render: once through the typed hook and once through a stock
 * `@openfeature/react-sdk` hook, in the same component.
 */
let commits: Commit[] = [];

function CommitRecorder() {
  const typed = useFeatureFlagDetails("newBalances");
  const stock = useBooleanFlagDetails("newBalances", false);
  const stockQuery = useFlag("newBalances", false);

  useLayoutEffect(() => {
    expect(stockQuery.value).toBe(stock.value);
    commits.push({
      typed: typed.value,
      stock: stock.value,
      typedError: typed.errorCode,
      stockError: stock.errorCode,
    });
  });

  return null;
}

/** Typed and stock reads saw the same value and error on every commit. */
function expectHooksAgree() {
  for (const commit of commits) {
    expect(commit.typed).toBe(commit.stock);
    expect(commit.typedError).toBe(commit.stockError);
  }
}

function Flags() {
  const newBalances = useFeatureFlag("newBalances");
  const checkoutCopy = useFeatureFlagDetails("checkoutCopy");
  const syncBatchSize = useFeatureFlag("syncBatchSize");
  const receiptLimits = useFeatureFlag("receiptLimits");

  return (
    <output>
      {JSON.stringify({
        newBalances,
        checkoutCopy: checkoutCopy.value,
        checkoutReason: checkoutCopy.reason,
        syncBatchSize,
        perMinute: receiptLimits.perMinute,
      })}
    </output>
  );
}

let root: Root;
let container: HTMLDivElement;
let domainCount = 0;

function rendered() {
  return JSON.parse(container.querySelector("output")?.textContent ?? "null");
}

function createDeferredWorker() {
  const pending: Array<(response: FeatureFlagsResponse) => void> = [];

  const evaluate: EvaluateFeatureFlags = () =>
    new Promise((resolve) => {
      pending.push(resolve);
    });

  return { evaluate, pending };
}

function createStorage(entries: Record<string, string> = {}): FeatureFlagsStorage {
  const values = new Map(Object.entries(entries));

  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function createHarness({
  evaluate,
  storage = createStorage(),
  privacySignal = true,
}: {
  evaluate: EvaluateFeatureFlags;
  storage?: FeatureFlagsStorage;
  privacySignal?: boolean;
}) {
  const domain = `trizum-react-test-${++domainCount}`;
  const foregroundListeners = new Set<() => void>();

  const provider = new TrizumFeatureFlagsProvider({
    evaluate,
    registry: testFlags,
    storage,
    hasPrivacySignal: () => privacySignal,
  });

  function render({
    userId,
    locale = "en",
    sessionPending = false,
    extra,
  }: {
    userId?: string;
    locale?: string;
    sessionPending?: boolean;
    extra?: ReactNode;
  }) {
    return act(async () =>
      root.render(
        <StrictMode>
          <FeatureFlagsBoundary
            appVersion="1.18.0"
            domain={domain}
            foregroundRefreshIntervalMs={0}
            listenForForeground={(listener) => {
              foregroundListeners.add(listener);

              return () => foregroundListeners.delete(listener);
            }}
            locale={locale}
            platform="web"
            provider={provider}
            sessionPending={sessionPending}
            userId={userId}
          >
            <Flags />
            <CommitRecorder />
            {extra}
          </FeatureFlagsBoundary>
        </StrictMode>,
      ),
    );
  }

  return {
    render,
    returnToForeground: () =>
      act(async () => {
        for (const listener of foregroundListeners) listener();
      }),
  };
}

beforeEach(() => {
  commits = [];
  // SAFETY: React reads this optional test-only flag from the global object; production globals do not declare it.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("FeatureFlagsProvider", () => {
  test("updates the support ID when another tab replaces or clears the device key", async () => {
    const originalId = "0123456789abcdef0123456789abcdef";
    const replacementId = "fedcba9876543210fedcba9876543210";
    const storage = createStorage({ [ANONYMOUS_ID_KEY]: originalId });

    const harness = createHarness({
      evaluate: createDeferredWorker().evaluate,
      storage,
      privacySignal: false,
    });

    function SupportId() {
      return <span data-support-id>{useFeatureFlagTargetingKey()}</span>;
    }

    await harness.render({ extra: <SupportId /> });
    const supportId = container.querySelector("[data-support-id]");
    expect(supportId?.textContent).toBe(`anon:${originalId}`);

    await act(async () => {
      storage.setItem(ANONYMOUS_ID_KEY, replacementId);
      window.dispatchEvent(new StorageEvent("storage", { key: ANONYMOUS_ID_KEY }));
    });
    expect(supportId?.textContent).toBe(`anon:${replacementId}`);

    await act(async () => {
      storage.removeItem(ANONYMOUS_ID_KEY);
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(supportId?.textContent).toBe("");
  });

  test("renders cached flags on first paint and updates when the refresh lands", async () => {
    const worker = createDeferredWorker();

    const harness = createHarness({
      evaluate: worker.evaluate,
      storage: createStorage({
        "trizum.feature-flags.v2.user%3Aalice": JSON.stringify({
          version: 2,
          fetchedAt: 1,
          targeting: {
            mode: "account",
            platform: "web",
            appVersion: "1.18.0",
            locale: "en",
            anonymousId: null,
          },
          flags: { newBalances: { value: true }, checkoutCopy: { value: "cached" } },
        }),
      }),
    });

    await harness.render({ userId: "alice" });

    expect(rendered()).toEqual({
      newBalances: true,
      checkoutCopy: "cached",
      checkoutReason: "CACHED",
      syncBatchSize: 10,
      perMinute: 1,
    });
    expect(worker.pending).toHaveLength(1);

    await act(async () =>
      worker.pending[0]?.({
        userId: "alice",
        flags: {
          newBalances: { value: false },
          checkoutCopy: { value: "fresh", reason: "SPLIT" },
          syncBatchSize: { value: 25 },
          receiptLimits: { value: { perMinute: 3 } },
        },
      }),
    );

    expect(rendered()).toEqual({
      newBalances: false,
      checkoutCopy: "fresh",
      checkoutReason: "SPLIT",
      syncBatchSize: 25,
      perMinute: 3,
    });
  });

  test("switches typed and stock hooks together, before paint, when the account changes", async () => {
    const worker = createDeferredWorker();
    const harness = createHarness({ evaluate: worker.evaluate });

    await harness.render({ userId: "alice" });
    await act(async () =>
      worker.pending[0]?.({ userId: "alice", flags: { newBalances: { value: true } } }),
    );
    expect(rendered().newBalances).toBe(true);
    expectHooksAgree();

    commits = [];
    await harness.render({});
    // Every commit agrees, and the last one, the one painted, no longer shows Alice's flag.
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: false, stock: false });
    expect(rendered().newBalances).toBe(false);
    expect(worker.pending).toHaveLength(2);

    commits = [];
    await harness.render({ userId: "bob" });
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: false, stock: false });

    commits = [];
    await harness.render({ userId: "alice" });
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: true, stock: true });
    expect(rendered().newBalances).toBe(true);
  });

  test("switches typed and stock hooks together, before paint, when the language changes", async () => {
    const worker = createDeferredWorker();
    const harness = createHarness({ evaluate: worker.evaluate });

    await harness.render({ userId: "alice", locale: "en" });
    await act(async () =>
      worker.pending[0]?.({ userId: "alice", flags: { newBalances: { value: true } } }),
    );
    expect(rendered().newBalances).toBe(true);

    commits = [];
    await harness.render({ userId: "alice", locale: "es" });
    expect(commits.length).toBeGreaterThan(0);
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: false, stock: false });

    commits = [];
    await act(async () =>
      worker.pending[1]?.({ userId: "alice", flags: { newBalances: { value: true } } }),
    );
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: true, stock: true });
    expect(rendered().newBalances).toBe(true);
  });

  test("a hook that mounts with a language change never sees the previous language", async () => {
    const worker = createDeferredWorker();
    const harness = createHarness({ evaluate: worker.evaluate });
    const mounted: Array<{ typed: boolean; stock: boolean; painted: string | undefined }> = [];

    function NewConsumer() {
      const typed = useFeatureFlag("newBalances");
      const stock = useFlag("newBalances", false).value;

      useLayoutEffect(() => {
        // Layout effects run after the DOM is updated and before the browser paints it.
        mounted.push({
          typed,
          stock,
          painted: container.querySelector("[data-new-consumer]")?.textContent ?? undefined,
        });
      });

      return <span data-new-consumer>{String(typed && stock)}</span>;
    }

    await harness.render({ userId: "alice", locale: "en" });
    await act(async () =>
      worker.pending[0]?.({ userId: "alice", flags: { newBalances: { value: true } } }),
    );
    expect(rendered().newBalances).toBe(true);

    // Spanish has no flags yet, so its value differs from the English one.
    commits = [];
    await harness.render({ userId: "alice", locale: "es", extra: <NewConsumer /> });

    expect(mounted.length).toBeGreaterThan(0);
    expect(mounted.every((commit) => !commit.typed && !commit.stock)).toBe(true);
    expect(mounted.every((commit) => commit.painted === "false")).toBe(true);
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: false, stock: false });
  });

  test("waits for the session, then refreshes on return to the foreground", async () => {
    const worker = createDeferredWorker();
    const harness = createHarness({ evaluate: worker.evaluate });

    await harness.render({ sessionPending: true });
    expect(worker.pending).toHaveLength(0);

    await harness.render({});
    expect(worker.pending).toHaveLength(1);
    await act(async () => worker.pending[0]?.({ userId: null, flags: {} }));

    await harness.returnToForeground();
    expect(worker.pending).toHaveLength(2);
    await act(async () =>
      worker.pending[1]?.({ userId: null, flags: { syncBatchSize: { value: 99 } } }),
    );
    expect(rendered().syncBatchSize).toBe(99);
  });

  test("refreshes flags that failed offline once the browser is back online", async () => {
    let online = false;
    let requests = 0;

    const harness = createHarness({
      evaluate: async () => {
        requests += 1;

        if (!online) throw new TypeError("Failed to fetch");

        return { userId: null, flags: { syncBatchSize: { value: 99 } } };
      },
    });

    await harness.render({});
    expect(requests).toBe(1);
    expect(rendered().syncBatchSize).toBe(10);

    // The auth client also revalidates its session when the browser comes back online.
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => Response.json(null)),
    );
    online = true;
    await act(async () => window.dispatchEvent(new Event("online")));

    expect(requests).toBe(2);
    expect(rendered().syncBatchSize).toBe(99);
  });

  describe("when the browser comes back online while an offline request is still out", () => {
    /** A Worker whose requests each wait for the test to resolve or reject them. */
    function createSettlableWorker() {
      const pending: Array<{
        resolve: (response: FeatureFlagsResponse) => void;
        reject: (error: Error) => void;
      }> = [];

      const evaluate: EvaluateFeatureFlags = () =>
        new Promise((resolve, reject) => {
          pending.push({ resolve, reject });
        });

      return { evaluate, pending };
    }

    function stubAuthRevalidation() {
      // The auth client also revalidates its session when the browser comes back online.
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async () => Response.json(null)),
      );
    }

    test("retries once after the offline request fails", async () => {
      const worker = createSettlableWorker();
      const harness = createHarness({ evaluate: worker.evaluate });

      await harness.render({});
      expect(worker.pending).toHaveLength(1);

      stubAuthRevalidation();
      await act(async () => window.dispatchEvent(new Event("online")));
      // The identical request is still out, so the event joins it.
      expect(worker.pending).toHaveLength(1);

      await act(async () => worker.pending[0]?.reject(new TypeError("Failed to fetch")));
      expect(worker.pending).toHaveLength(2);

      await act(async () =>
        worker.pending[1]?.resolve({ userId: null, flags: { syncBatchSize: { value: 99 } } }),
      );
      expect(rendered().syncBatchSize).toBe(99);
      expect(worker.pending).toHaveLength(2);
    });

    test("doesn't retry when the offline request succeeds after all", async () => {
      const worker = createSettlableWorker();
      const harness = createHarness({ evaluate: worker.evaluate });

      await harness.render({});
      stubAuthRevalidation();
      await act(async () => window.dispatchEvent(new Event("online")));

      await act(async () =>
        worker.pending[0]?.resolve({ userId: null, flags: { syncBatchSize: { value: 42 } } }),
      );

      expect(worker.pending).toHaveLength(1);
      expect(rendered().syncBatchSize).toBe(42);
    });

    test("retries only once for several online events", async () => {
      const worker = createSettlableWorker();
      const harness = createHarness({ evaluate: worker.evaluate });

      await harness.render({});
      stubAuthRevalidation();
      await act(async () => {
        window.dispatchEvent(new Event("online"));
        window.dispatchEvent(new Event("online"));
      });
      expect(worker.pending).toHaveLength(1);

      await act(async () => worker.pending[0]?.reject(new TypeError("Failed to fetch")));
      expect(worker.pending).toHaveLength(2);

      await act(async () =>
        worker.pending[1]?.resolve({ userId: null, flags: { syncBatchSize: { value: 99 } } }),
      );
      expect(worker.pending).toHaveLength(2);
      expect(rendered().syncBatchSize).toBe(99);
    });
  });

  test("accepts a standard OpenFeature provider for tests and development", async () => {
    const domain = `trizum-react-test-${++domainCount}`;

    const provider = new InMemoryProvider({
      checkoutCopy: {
        disabled: false,
        variants: { a: "control", b: "treatment" },
        defaultVariant: "b",
      },
    });

    await renderBoundary(domain, provider);

    expect(rendered()).toMatchObject({ checkoutCopy: "treatment", newBalances: false });
  });

  test("agrees with stock hooks while a provider's initialize is pending", async () => {
    const domain = `trizum-react-test-${++domainCount}`;
    let finishInitialize = () => {};

    const provider: Provider = {
      metadata: { name: "slow" },
      runsOn: "client",
      events: new OpenFeatureEventEmitter(),
      initialize: () =>
        new Promise<void>((resolve) => {
          finishInitialize = resolve;
        }),
      resolveBooleanEvaluation: () => ({ value: true, reason: StandardResolutionReasons.STATIC }),
      resolveStringEvaluation: (_key, value) => ({ value }),
      resolveNumberEvaluation: (_key, value) => ({ value }),
      resolveObjectEvaluation: (_key, value) => ({ value }),
    };

    await renderBoundary(domain, provider);

    expect(commits.length).toBeGreaterThan(0);
    expectHooksAgree();
    expect(commits[0]).toEqual({
      typed: false,
      stock: false,
      typedError: "PROVIDER_NOT_READY",
      stockError: "PROVIDER_NOT_READY",
    });

    commits = [];
    await act(async () => finishInitialize());

    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: true, stock: true, typedError: undefined });
  });

  test("keeps a pending provider not ready through a language change, then applies it", async () => {
    const domain = `trizum-react-test-${++domainCount}`;
    let finishInitialize = () => {};

    const provider: Provider = {
      metadata: { name: "slow-by-locale" },
      runsOn: "client",
      events: new OpenFeatureEventEmitter(),
      initialize: () =>
        new Promise<void>((resolve) => {
          finishInitialize = resolve;
        }),
      resolveBooleanEvaluation: (_key, _value, context) => ({
        value: context.locale === "es",
        reason: StandardResolutionReasons.TARGETING_MATCH,
      }),
      resolveStringEvaluation: (_key, value) => ({ value }),
      resolveNumberEvaluation: (_key, value) => ({ value }),
      resolveObjectEvaluation: (_key, value) => ({ value }),
    };

    await renderBoundary(domain, provider, <Flags />, { locale: "en" });
    expect(commits.at(-1)).toMatchObject({ typedError: "PROVIDER_NOT_READY" });

    commits = [];
    await renderBoundary(domain, provider, <Flags />, { locale: "es" });

    expect(commits.length).toBeGreaterThan(0);
    expectHooksAgree();
    expect(commits.every((commit) => commit.stockError === "PROVIDER_NOT_READY")).toBe(true);

    commits = [];
    await act(async () => finishInitialize());

    expectHooksAgree();
    expect(commits.at(-1)).toEqual({
      typed: true,
      stock: true,
      typedError: undefined,
      stockError: undefined,
    });
    expect(OpenFeature.getContext(domain)).toMatchObject({ locale: "es" });
  });

  test("a superseded provider's initialize never marks the pending one ready", async () => {
    // Under Strict Mode the same provider is bound twice, so its first `initialize` is superseded.
    const strictDomain = `trizum-react-test-${++domainCount}`;
    const strict = createSlowProvider("strict");

    await renderBoundary(strictDomain, strict.provider, <Flags />, { strict: true });
    expect(strict.pending).toHaveLength(2);

    commits = [];
    await act(async () => strict.pending[0]?.());
    expectHooksAgree();
    expect(commits.every((commit) => commit.stockError === "PROVIDER_NOT_READY")).toBe(true);
    expect(OpenFeature.getClient(strictDomain).providerStatus).toBe(ProviderStatus.NOT_READY);

    commits = [];
    await act(async () => strict.pending[1]?.());
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: true, stock: true, stockError: undefined });

    await act(async () => root.render(null));

    // An ordinary replacement: the first provider settles while the second is still pending.
    const domain = `trizum-react-test-${++domainCount}`;
    const first = createSlowProvider("first");
    const second = createSlowProvider("second");

    await renderBoundary(domain, first.provider);
    await renderBoundary(domain, second.provider);

    commits = [];
    await act(async () => first.pending[0]?.());
    expectHooksAgree();
    expect(commits.every((commit) => commit.stockError === "PROVIDER_NOT_READY")).toBe(true);
    expect(OpenFeature.getClient(domain).providerStatus).toBe(ProviderStatus.NOT_READY);

    commits = [];
    await renderBoundary(domain, second.provider);
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ stockError: "PROVIDER_NOT_READY" });

    commits = [];
    await act(async () => second.pending[0]?.());
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: true, stock: true, stockError: undefined });
  });

  test("a context change never revives a provider that failed fatally", async () => {
    const domain = `trizum-react-test-${++domainCount}`;

    const provider: Provider = {
      metadata: { name: "fatal" },
      runsOn: "client",
      events: new OpenFeatureEventEmitter(),
      initialize: () => Promise.reject(new ProviderFatalError("Unrecoverable")),
      onContextChange: () => {},
      resolveBooleanEvaluation: () => ({ value: true, reason: StandardResolutionReasons.STATIC }),
      resolveStringEvaluation: (_key, value) => ({ value }),
      resolveNumberEvaluation: (_key, value) => ({ value }),
      resolveObjectEvaluation: (_key, value) => ({ value }),
    };

    await renderBoundary(domain, provider, <Flags />, { locale: "en" });
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: false, stockError: "PROVIDER_FATAL" });

    commits = [];
    await renderBoundary(domain, provider, <Flags />, { locale: "es" });

    expect(commits.length).toBeGreaterThan(0);
    expectHooksAgree();
    expect(commits.every((commit) => commit.stockError === "PROVIDER_FATAL")).toBe(true);
    expect(commits.every((commit) => !commit.typed && !commit.stock)).toBe(true);
    expect(OpenFeature.getClient(domain).providerStatus).toBe(ProviderStatus.FATAL);
  });

  test("a render abandoned before it commits leaves no provider bound", async () => {
    const first = `trizum-react-test-${++domainCount}`;
    const second = `trizum-react-test-${++domainCount}`;

    const provider = Object.assign(
      new InMemoryProvider({
        checkoutCopy: { disabled: false, variants: { only: "scoped" }, defaultVariant: "only" },
      }),
      { domainScoped: true },
    );

    function Suspends(): ReactNode {
      return use(neverSettles);
    }

    // The sibling suspends, so the boundary renders but never commits.
    await act(async () =>
      root.render(
        <Suspense fallback={null}>
          <FeatureFlagsBoundary
            domain={first}
            listenForForeground={() => () => {}}
            platform="ios"
            provider={provider}
            sessionPending={false}
          >
            <Flags />
          </FeatureFlagsBoundary>
          <Suspends />
        </Suspense>,
      ),
    );

    expect(OpenFeature.getProvider(first)).not.toBe(provider);

    // A domain-scoped provider bound to `first` couldn't move to `second`.
    await renderBoundary(second, provider, <Flags />, { strict: true });
    expect(OpenFeature.getProvider(second)).toBe(provider);
    expect(rendered().checkoutCopy).toBe("scoped");
  });

  test("a hook a locale-aware descendant mounts mid-switch settles on the new language offline", async () => {
    const LocaleContext = createContext("en");
    const domain = `trizum-react-test-${++domainCount}`;
    const mounted: Array<{ typed: boolean; stock: boolean }> = [];
    const contextChanged = vi.fn<() => void>();

    const provider = new TrizumFeatureFlagsProvider({
      evaluate: () => Promise.reject(new TypeError("Network request failed")),
      registry: testFlags,
      storage: createStorage({
        "trizum.feature-flags.v2.user%3Aalice": JSON.stringify({
          version: 2,
          fetchedAt: 1,
          targeting: {
            mode: "account",
            platform: "web",
            appVersion: null,
            locale: "en",
            anonymousId: null,
          },
          flags: { newBalances: { value: true } },
        }),
      }),
      hasPrivacySignal: () => true,
    });

    function SpanishOnly() {
      const typed = useFeatureFlag("newBalances");
      const stock = useFlag("newBalances", false).value;
      const client = useOpenFeatureClient();

      useLayoutEffect(() => {
        mounted.push({ typed, stock });
      });

      // Subscribed after the commit, like OpenFeature's hooks, so after the change was emitted.
      useEffect(() => {
        const controller = new AbortController();

        client.addHandler(ProviderEvents.ContextChanged, contextChanged, {
          signal: controller.signal,
        });

        return () => controller.abort();
      }, [client]);

      return null;
    }

    // Re-rendered by the locale itself, before the boundary applies the new context. Outside
    // Strict Mode, whose second effect run would re-evaluate the hook and hide a missed change.
    function LocaleAware() {
      return use(LocaleContext) === "es" ? <SpanishOnly /> : null;
    }

    // The same elements on every render, as the app's providers pass them, so only the locale
    // re-renders `LocaleAware`, and nothing re-renders the hook it mounts once it has.
    const children = (
      <>
        <LocaleAware />
        <CommitRecorder />
      </>
    );

    const render = (locale: string) =>
      act(async () =>
        root.render(
          <LocaleContext value={locale}>
            <FeatureFlagsBoundary
              domain={domain}
              listenForForeground={() => () => {}}
              locale={locale}
              platform="web"
              provider={provider}
              sessionPending={false}
              userId="alice"
            >
              {children}
            </FeatureFlagsBoundary>
          </LocaleContext>,
        ),
      );

    await render("en");
    expect(commits.at(-1)).toMatchObject({ typed: true, stock: true });

    commits = [];
    await render("es");

    // English flags are cached; Spanish has none, so it uses the default.
    expect(mounted.at(0)).toEqual({ typed: true, stock: true });
    expect(mounted.at(-1)).toEqual({ typed: false, stock: false });
    // The change it rendered too early for is replayed when it subscribes.
    expect(contextChanged).toHaveBeenCalledOnce();
    expectHooksAgree();
    expect(commits.at(-1)).toMatchObject({ typed: false, stock: false });
  });

  test("does not replay ContextChanged during async reconciliation or for subscribers mounted after settlement", async () => {
    const domain = `trizum-react-test-${++domainCount}`;
    let resolveInit!: () => void;
    let resolveReconcile!: () => void;

    const initPromise = new Promise<void>((resolve) => {
      resolveInit = resolve;
    });

    const reconcilePromise = new Promise<void>((resolve) => {
      resolveReconcile = resolve;
    });

    const mountedDuringReconciling = vi.fn<() => void>();
    const mountedAfterSettlement = vi.fn<() => void>();
    let locale: EvaluationContext[string] | undefined;

    const provider: Provider = {
      metadata: { name: "async-reconcile" },
      runsOn: "client",
      events: new OpenFeatureEventEmitter(),
      initialize: async (context?: EvaluationContext) => {
        await initPromise;
        locale = context?.locale;
      },
      onContextChange: async (_old, context) => {
        await reconcilePromise;
        locale = context.locale;
      },
      resolveBooleanEvaluation: () => ({ value: locale === "es" }),
      resolveStringEvaluation: (_key, value) => ({ value }),
      resolveNumberEvaluation: (_key, value) => ({ value }),
      resolveObjectEvaluation: (_key, value) => ({ value }),
    };

    function Subscriber({ onContextChanged }: { onContextChanged: () => void }) {
      const client = useOpenFeatureClient();

      useEffect(() => {
        const controller = new AbortController();

        client.addHandler(ProviderEvents.ContextChanged, onContextChanged, {
          signal: controller.signal,
        });

        return () => controller.abort();
      }, [client, onContextChanged]);

      return null;
    }

    // Mount and change locale before initialize resolves, so applyContext runs asynchronously.
    await renderBoundary(domain, provider, <Flags />, { locale: "en" });
    await renderBoundary(
      domain,
      provider,
      <>
        <Flags />
        <Subscriber onContextChanged={mountedDuringReconciling} />
      </>,
      { locale: "es" },
    );

    // Resolve initialize: provider enters RECONCILING while awaiting reconcilePromise.
    await act(async () => {
      resolveInit();
      await Promise.resolve();
    });

    expect(OpenFeature.getClient(domain).providerStatus).toBe(ProviderStatus.RECONCILING);
    expect(mountedDuringReconciling).not.toHaveBeenCalled();

    // Even mounting a brand-new subscriber while reconciling must NOT get a premature replay.
    const lateDuringReconcile = vi.fn<() => void>();
    await renderBoundary(
      domain,
      provider,
      <>
        <Flags />
        <Subscriber onContextChanged={mountedDuringReconciling} />
        <Subscriber onContextChanged={lateDuringReconcile} />
      </>,
      { locale: "es" },
    );
    expect(lateDuringReconcile).not.toHaveBeenCalled();

    // Once reconciliation finishes, the SDK emits ContextChanged once at READY.
    await act(async () => {
      resolveReconcile();
      await Promise.resolve();
    });
    expect(OpenFeature.getClient(domain).providerStatus).toBe(ProviderStatus.READY);
    expect(mountedDuringReconciling).toHaveBeenCalledOnce();
    expect(lateDuringReconcile).toHaveBeenCalledOnce();

    // A subscriber mounted AFTER settlement receives zero spurious replays.
    await renderBoundary(
      domain,
      provider,
      <>
        <Flags />
        <Subscriber onContextChanged={mountedAfterSettlement} />
      </>,
      { locale: "es" },
    );
    expect(mountedAfterSettlement).not.toHaveBeenCalled();
  });

  test("unbinds on unmount, so a remount with another language reaches the provider", async () => {
    const domain = `trizum-react-test-${++domainCount}`;
    let locale: unknown;

    const provider: Provider = {
      metadata: { name: "by-locale" },
      runsOn: "client",
      events: new OpenFeatureEventEmitter(),
      initialize: async (context?: EvaluationContext) => {
        locale = context?.locale;
      },
      onContextChange: (_old, context) => {
        locale = context.locale;
      },
      resolveBooleanEvaluation: () => ({ value: locale === "es" }),
      resolveStringEvaluation: (_key, value) => ({ value }),
      resolveNumberEvaluation: (_key, value) => ({ value }),
      resolveObjectEvaluation: (_key, value) => ({ value }),
    };

    await renderBoundary(domain, provider, <Flags />, { locale: "en", strict: true });
    expect(rendered().newBalances).toBe(false);

    await act(async () => root.render(null));
    expect(OpenFeature.getProvider(domain)).toBe(NOOP_PROVIDER);

    await renderBoundary(domain, provider, <Flags />, { locale: "es", strict: true });
    expect(rendered().newBalances).toBe(true);
    expectHooksAgree();
  });

  test("moves a domain-scoped provider to another domain", async () => {
    const first = `trizum-react-test-${++domainCount}`;
    const second = `trizum-react-test-${++domainCount}`;

    const provider = Object.assign(
      new InMemoryProvider({
        checkoutCopy: { disabled: false, variants: { only: "scoped" }, defaultVariant: "only" },
      }),
      { domainScoped: true },
    );

    await renderBoundary(first, provider, <Flags />, { strict: true });
    expect(rendered().checkoutCopy).toBe("scoped");

    await renderBoundary(second, provider, <Flags />, { strict: true });
    expect(rendered().checkoutCopy).toBe("scoped");
    expect(OpenFeature.getProvider(first)).toBe(NOOP_PROVIDER);
    expect(OpenFeature.getProvider(second)).toBe(provider);
    expectHooksAgree();
  });

  test("switching a mounted hook to a flag of another type never reports a mismatch", async () => {
    const domain = `trizum-react-test-${++domainCount}`;
    let showBoolean = () => {};
    const seen: Array<{ key: string; value: string | boolean; error: string | undefined }> = [];

    function Switching() {
      const [key, setKey] = useState<"checkoutCopy" | "newBalances">("checkoutCopy");
      const typed = useFeatureFlagDetails(key);

      showBoolean = () => setKey("newBalances");

      useLayoutEffect(() => {
        seen.push({ key: typed.flagKey, value: typed.value, error: typed.errorCode });
      });

      return null;
    }

    await renderBoundary(domain, new InMemoryProvider({}), <Switching />);
    await act(async () => showBoolean());

    expect(seen.at(0)).toEqual({ key: "checkoutCopy", value: "control", error: "FLAG_NOT_FOUND" });
    expect(seen.at(-1)).toEqual({ key: "newBalances", value: false, error: "FLAG_NOT_FOUND" });
    // Every commit, including the one right after the switch, reads the key it asked for.
    expect(seen.every(({ error }) => error !== "TYPE_MISMATCH")).toBe(true);
    expect(
      seen.every(({ key, value }) => value === (key === "newBalances" ? false : "control")),
    ).toBe(true);
  });

  test("rebinds to a replaced provider and follows its updates", async () => {
    const domain = `trizum-react-test-${++domainCount}`;

    const copy = (value: string) => ({
      checkoutCopy: { disabled: false, variants: { only: value }, defaultVariant: "only" },
    });

    const first = new InMemoryProvider(copy("first"));
    const second = new InMemoryProvider(copy("second"));

    await renderBoundary(domain, first);
    expect(rendered().checkoutCopy).toBe("first");

    await renderBoundary(domain, second);
    expect(rendered().checkoutCopy).toBe("second");

    await act(async () => second.putConfiguration(copy("updated")));
    expect(rendered().checkoutCopy).toBe("updated");

    // The replaced provider no longer reaches the boundary.
    await act(async () => first.putConfiguration(copy("stale")));
    expect(rendered().checkoutCopy).toBe("updated");
    expectHooksAgree();
  });

  test("validates object values from any provider and returns them frozen", async () => {
    const domain = `trizum-react-test-${++domainCount}`;

    const limits = (value: { perMinute: number | string }) => ({
      receiptLimits: { disabled: false, variants: { only: value }, defaultVariant: "only" },
    });

    const provider = new InMemoryProvider(limits({ perMinute: "wrong" }));
    let details: ReturnType<typeof useFeatureFlagDetails<"receiptLimits">> | undefined;

    function ReceiptLimits() {
      details = useFeatureFlagDetails("receiptLimits");

      return null;
    }

    await renderBoundary(domain, provider, <ReceiptLimits />);

    expect(details).toMatchObject({
      value: { perMinute: 1 },
      reason: "ERROR",
      errorCode: "TYPE_MISMATCH",
    });
    expect(details?.value).toBe(testFlags.receiptLimits.defaultValue);

    const mutable = { perMinute: 7 };

    await act(async () => provider.putConfiguration(limits(mutable)));

    expect(details).toMatchObject({ value: { perMinute: 7 } });
    expect(details?.errorCode).toBeUndefined();
    expect(Object.isFrozen(details?.value)).toBe(true);

    // Changing the provider's own object never reaches the value the hook returned.
    mutable.perMinute = 99;
    expect(details?.value.perMinute).toBe(7);
  });
});

const neverSettles = new Promise<ReactNode>(() => {});

/** A provider whose every `initialize` call waits until the test settles it. */
function createSlowProvider(name: string) {
  const pending: Array<() => void> = [];

  const provider: Provider = {
    metadata: { name },
    runsOn: "client",
    events: new OpenFeatureEventEmitter(),
    initialize: () =>
      new Promise<void>((resolve) => {
        pending.push(resolve);
      }),
    resolveBooleanEvaluation: () => ({ value: true, reason: StandardResolutionReasons.STATIC }),
    resolveStringEvaluation: (_key, value) => ({ value }),
    resolveNumberEvaluation: (_key, value) => ({ value }),
    resolveObjectEvaluation: (_key, value) => ({ value }),
  };

  return { provider, pending };
}

async function renderBoundary(
  domain: string,
  provider: Provider,
  children: ReactNode = <Flags />,
  { locale, strict = false }: { locale?: string; strict?: boolean } = {},
) {
  const boundary = (
    <FeatureFlagsBoundary
      domain={domain}
      listenForForeground={() => () => {}}
      locale={locale}
      platform="ios"
      provider={provider}
      sessionPending={false}
    >
      {children}
      <CommitRecorder />
    </FeatureFlagsBoundary>
  );

  await act(async () => root.render(strict ? <StrictMode>{boundary}</StrictMode> : boundary));
}

describe("getFeatureFlagsSession", () => {
  test("treats a session that isn't known to be signed out as pending", () => {
    expect(getFeatureFlagsSession({ data: null, isSignedOut: false })).toEqual({
      sessionPending: true,
      userId: undefined,
    });
  });

  test("treats a confirmed sign-out as signed out", () => {
    expect(getFeatureFlagsSession({ data: null, isSignedOut: true })).toEqual({
      sessionPending: false,
      userId: undefined,
    });
  });

  test("keeps a remembered account even when the latest read failed", () => {
    expect(getFeatureFlagsSession({ data: { user: { id: "alice" } }, isSignedOut: false })).toEqual(
      { sessionPending: false, userId: "alice" },
    );
  });

  test("going offline during the first session lookup keeps flags pending, not signed out", async () => {
    let online = true;
    let answerLookup: (response: Response) => void = () => {};
    let failLookup: (error: Error) => void = () => {};

    const session = createRememberedAuthSession({
      storage: () => undefined,
      fetch: vi.fn<typeof fetch>(
        () =>
          new Promise((resolve, reject) => {
            answerLookup = resolve;
            failLookup = reject;
          }),
      ),
      clearToken: vi.fn<() => void>(),
      captureToken: vi.fn<(response: Response, token?: string) => void>(),
      isOnline: () => online,
    });

    const flagsSession = () =>
      getFeatureFlagsSession({
        data: null,
        isSignedOut: isRememberedSessionSignedOut(session.getSnapshot()),
      });

    const lookup = session.fetch("https://trizum.app/api/auth/get-session");

    expect(flagsSession().sessionPending).toBe(true);

    // Offline before the lookup records anything: no error yet, but nothing is confirmed either.
    online = false;
    session.connectivityChanged();
    expect(session.getSnapshot()).toMatchObject({ user: null, error: null, isOffline: true });
    expect(flagsSession().sessionPending).toBe(true);

    failLookup(new TypeError("Network request failed"));
    await expect(lookup).rejects.toThrow("Network request failed");
    expect(flagsSession().sessionPending).toBe(true);

    // Back online, a lookup that finds nobody is the confirmed sign-out.
    online = true;
    session.connectivityChanged();

    const retry = session.fetch("https://trizum.app/api/auth/get-session");

    answerLookup(Response.json(null));
    await retry;
    expect(flagsSession()).toEqual({ sessionPending: false, userId: undefined });
  });
});
