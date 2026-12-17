import {
  ErrorCode,
  OpenFeature,
  ProviderEvents,
  type EvaluationContext,
} from "@openfeature/web-sdk";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import type { FeatureFlagsRequest, FeatureFlagsResponse } from "../api/featureFlagsContract.ts";
import { defineFeatureFlags } from "./registry.ts";
import {
  TrizumFeatureFlagsProvider,
  type EvaluateFeatureFlags,
  type FeatureFlagsAppContext,
  type FeatureFlagsStorage,
} from "./trizumFeatureFlagsProvider.ts";

const testFlags = defineFeatureFlags({
  newBalances: { type: "boolean", defaultValue: false, description: "Boolean." },
  checkoutCopy: { type: "string", defaultValue: "control", description: "String." },
  syncBatchSize: { type: "number", defaultValue: 10, description: "Number." },
  receiptLimits: {
    type: "object",
    schema: z.object({ perMinute: z.number(), models: z.array(z.string()).optional() }),
    defaultValue: { perMinute: 1 },
    description: "Object.",
  },
});

const ANONYMOUS_ID = "0123456789abcdef0123456789abcdef";

const signedOut: FeatureFlagsAppContext = {
  platform: "web",
  appVersion: "1.18.0",
  locale: "en",
};

const alice: FeatureFlagsAppContext = { ...signedOut, userId: "user-alice" };
const bob: FeatureFlagsAppContext = { ...signedOut, userId: "user-bob" };

const ALICE_CACHE_KEY = "trizum.feature-flags.v2.user%3Auser-alice";
const ANONYMOUS_CACHE_KEY = "trizum.feature-flags.v2.anonymous";
const ANONYMOUS_ID_KEY = "trizum.feature-flags.anonymous-id.v1";

/** A stored snapshot, by default for Alice's account in English on web 1.18.0. */
function cachedSnapshot(
  flags: FeatureFlagsResponse["flags"],
  targeting: Partial<
    Record<"mode" | "platform" | "appVersion" | "locale" | "anonymousId", string | null>
  > = {},
) {
  return JSON.stringify({
    version: 2,
    fetchedAt: 1,
    targeting: {
      mode: "account",
      platform: "web",
      appVersion: "1.18.0",
      locale: "en",
      anonymousId: null,
      ...targeting,
    },
    flags,
  });
}

function createStorage(entries: Record<string, string> = {}) {
  const values = new Map(Object.entries(entries));

  const storage: FeatureFlagsStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };

  return { storage, values };
}

function respond(
  flags: FeatureFlagsResponse["flags"],
  userId: string | null = null,
): Promise<FeatureFlagsResponse> {
  return Promise.resolve({ userId, flags });
}

/** A Worker stand-in whose responses each test settles by hand. */
function createDeferredWorker() {
  const requests: Array<{
    request: FeatureFlagsRequest;
    signal: AbortSignal;
    resolve: (response: FeatureFlagsResponse) => void;
    reject: (error: Error) => void;
  }> = [];

  const evaluate: EvaluateFeatureFlags = (request, signal) =>
    new Promise((resolve, reject) => {
      requests.push({ request, signal, resolve, reject });
    });

  return { evaluate, requests };
}

let domainCount = 0;

/** Registers the provider under a fresh OpenFeature domain, as the app does. */
async function register(provider: TrizumFeatureFlagsProvider, context: FeatureFlagsAppContext) {
  const domain = `trizum-provider-test-${++domainCount}`;

  await OpenFeature.setProviderAndWait(domain, provider, context);

  return {
    client: OpenFeature.getClient(domain),
    setContext: (next: EvaluationContext) => OpenFeature.setContext(domain, next),
  };
}

function createProvider(
  options: Partial<ConstructorParameters<typeof TrizumFeatureFlagsProvider>[0]> = {},
) {
  return new TrizumFeatureFlagsProvider({
    evaluate: () => respond({}),
    registry: testFlags,
    storage: null,
    hasPrivacySignal: () => false,
    createAnonymousId: () => ANONYMOUS_ID,
    ...options,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("TrizumFeatureFlagsProvider", () => {
  test("reports the targeting key the Worker uses without creating a device key", async () => {
    const { storage, values } = createStorage();
    let privacySignal = false;
    const provider = createProvider({ storage, hasPrivacySignal: () => privacySignal });

    expect(provider.getTargetingKey(alice)).toBe("user:user-alice");
    expect(provider.getTargetingKey({ ...signedOut, sessionPending: true })).toBeUndefined();
    expect(provider.getTargetingKey(signedOut)).toBeUndefined();
    expect(values.has(ANONYMOUS_ID_KEY)).toBe(false);

    await provider.refresh(signedOut);

    expect(provider.getTargetingKey(signedOut)).toBe(`anon:${ANONYMOUS_ID}`);

    privacySignal = true;

    expect(provider.getTargetingKey(signedOut)).toBeUndefined();
    expect(provider.getTargetingKey(alice)).toBe("user:user-alice");
  });

  test("serves registry defaults on an offline cold start without a cache", async () => {
    const evaluate = vi.fn<EvaluateFeatureFlags>(() => Promise.reject(new Error("offline")));
    const provider = createProvider({ evaluate });
    const { client } = await register(provider, signedOut);

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: false,
      reason: "DEFAULT",
    });

    await provider.refresh(signedOut);

    expect(evaluate).toHaveBeenCalledOnce();
    expect(client.getStringValue("checkoutCopy", "control")).toBe("control");
  });

  test("retries once when a refresh asks to and the identical request it joined fails", async () => {
    const worker = createDeferredWorker();
    const provider = createProvider({ evaluate: worker.evaluate });
    const { client } = await register(provider, signedOut);
    const initial = provider.refresh(signedOut);

    expect(worker.requests).toHaveLength(1);

    const joined = provider.refresh(signedOut);
    const retried = provider.refresh(signedOut, { retryOnInFlightFailure: true });
    const retriedAgain = provider.refresh(signedOut, { retryOnInFlightFailure: true });

    expect(worker.requests).toHaveLength(1);

    worker.requests[0]?.reject(new Error("offline"));
    await Promise.all([initial, joined]);
    await vi.waitFor(() => expect(worker.requests).toHaveLength(2));

    worker.requests[1]?.resolve({ userId: null, flags: { newBalances: { value: true } } });
    await Promise.all([retried, retriedAgain]);

    expect(worker.requests).toHaveLength(2);
    expect(client.getBooleanValue("newBalances", false)).toBe(true);
  });

  test("doesn't retry a joined request that succeeds, or one superseded or closed", async () => {
    const worker = createDeferredWorker();
    const provider = createProvider({ evaluate: worker.evaluate });

    await register(provider, signedOut);

    const initial = provider.refresh(signedOut);
    const succeeded = provider.refresh(signedOut, { retryOnInFlightFailure: true });

    worker.requests[0]?.resolve({ userId: null, flags: {} });
    await Promise.all([initial, succeeded]);
    expect(worker.requests).toHaveLength(1);

    // A newer refresh for another context supersedes the failed one.
    const superseded = provider.refresh(alice);
    const waiting = provider.refresh(alice, { retryOnInFlightFailure: true });

    expect(worker.requests).toHaveLength(2);
    void provider.refresh(bob);
    worker.requests[1]?.reject(new Error("offline"));
    await Promise.all([superseded, waiting]);
    expect(worker.requests).toHaveLength(3);

    // Closing stops a pending retry.
    const closing = provider.refresh(bob, { retryOnInFlightFailure: true });

    await provider.onClose();
    worker.requests[2]?.reject(new Error("offline"));
    await closing;
    expect(worker.requests).toHaveLength(3);
  });

  test("hydrates synchronously from the cache before any request", async () => {
    const { storage } = createStorage({
      [ALICE_CACHE_KEY]: cachedSnapshot({
        newBalances: { value: true, variant: "on", reason: "SPLIT" },
      }),
    });

    const evaluate = vi.fn<EvaluateFeatureFlags>();
    const { client } = await register(createProvider({ evaluate, storage }), alice);

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: true,
      variant: "on",
      reason: "CACHED",
    });
    expect(evaluate).not.toHaveBeenCalled();
  });

  test("ignores unreadable or outdated caches", async () => {
    const { storage } = createStorage({
      [ANONYMOUS_CACHE_KEY]: "{not json",
      [ALICE_CACHE_KEY]: JSON.stringify({
        version: 1,
        fetchedAt: 1,
        flags: { newBalances: { value: true } },
      }),
    });

    const provider = createProvider({ storage });
    const { client, setContext } = await register(provider, signedOut);

    expect(client.getBooleanValue("newBalances", false)).toBe(false);
    await setContext(alice);
    expect(client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("resolves every value type and persists only validated, allowlisted flags", async () => {
    const { storage, values } = createStorage();

    const provider = createProvider({
      storage,
      evaluate: () =>
        respond({
          newBalances: { value: true, variant: "on", reason: "TARGETING_MATCH" },
          checkoutCopy: { value: "treatment", variant: "b", reason: "SPLIT" },
          syncBatchSize: { value: "fifty" },
          receiptLimits: { value: { perMinute: 5 }, variant: "v2" },
          serverOnly: { value: true },
        }),
    });

    const { client } = await register(provider, signedOut);

    await provider.refresh(signedOut);

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: true,
      variant: "on",
      reason: "TARGETING_MATCH",
    });
    expect(client.getStringDetails("checkoutCopy", "control")).toMatchObject({
      value: "treatment",
      reason: "SPLIT",
    });
    expect(client.getNumberDetails("syncBatchSize", 10)).toMatchObject({
      value: 10,
      reason: "ERROR",
      errorCode: "TYPE_MISMATCH",
    });
    expect(client.getObjectDetails("receiptLimits", { perMinute: 1 })).toMatchObject({
      value: { perMinute: 5 },
      variant: "v2",
      reason: "STATIC",
    });
    expect(client.getBooleanDetails("serverOnly", false)).toMatchObject({
      value: false,
      errorCode: "FLAG_NOT_FOUND",
    });
    expect(client.getStringDetails("newBalances", "x")).toMatchObject({
      value: "x",
      errorCode: "TYPE_MISMATCH",
    });

    const cached = JSON.parse(values.get(ANONYMOUS_CACHE_KEY) ?? "null");

    expect(Object.keys(cached.flags)).toEqual(["newBalances", "checkoutCopy", "receiptLimits"]);
  });

  test("emits ConfigurationChanged only for flags whose values changed", async () => {
    let flags: FeatureFlagsResponse["flags"] = { newBalances: { value: true } };
    const provider = createProvider({ evaluate: () => respond(flags) });
    const { client } = await register(provider, signedOut);
    const changes: Array<string[] | undefined> = [];

    client.addHandler(ProviderEvents.ConfigurationChanged, (details) => {
      changes.push(details?.flagsChanged);
    });

    await provider.refresh(signedOut);
    await provider.refresh(signedOut);
    flags = { newBalances: { value: true }, checkoutCopy: { value: "b" } };
    await provider.refresh(signedOut);

    expect(changes).toEqual([["newBalances"], ["checkoutCopy"]]);
  });

  test("keeps each account's flags apart across sign-in, sign-out, and account switches", async () => {
    const { storage } = createStorage();

    const evaluate = vi.fn<EvaluateFeatureFlags>(() =>
      respond({ newBalances: { value: true } }, "user-alice"),
    );

    const provider = createProvider({ evaluate, storage });
    const { client, setContext } = await register(provider, alice);

    await provider.refresh(alice);
    expect(client.getBooleanValue("newBalances", false)).toBe(true);

    evaluate.mockImplementation(() => new Promise(() => {}));
    await setContext(signedOut);
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    await setContext(bob);
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    await setContext(alice);
    expect(client.getBooleanValue("newBalances", false)).toBe(true);

    // A fresh provider, as after a relaunch, reads the same separation from storage.
    const relaunched = await register(createProvider({ evaluate, storage }), bob);

    expect(relaunched.client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test.each([
    // An expired cookie: the app thinks Alice is signed in, the Worker sees nobody.
    { answeredFor: null, context: alice },
    // Another tab signed Bob in: the cookie is Bob's while this tab still remembers Alice.
    { answeredFor: "user-bob", context: alice },
    // A sign-in elsewhere while this tab is signed out.
    { answeredFor: "user-bob", context: signedOut },
  ])(
    "discards an answer for $answeredFor while expecting $context.userId",
    async ({ answeredFor, context }) => {
      const { storage, values } = createStorage();

      const provider = createProvider({
        storage,
        evaluate: () => respond({ newBalances: { value: true } }, answeredFor),
      });

      const { client } = await register(provider, context);

      await provider.refresh(context);

      expect(client.getBooleanValue("newBalances", false)).toBe(false);
      expect(values.has(ALICE_CACHE_KEY)).toBe(false);
      expect(values.has(ANONYMOUS_CACHE_KEY)).toBe(false);
    },
  );

  test("gives up after the timeout and keeps the current snapshot", async () => {
    vi.useFakeTimers();

    const worker = createDeferredWorker();
    const provider = createProvider({ evaluate: worker.evaluate, timeoutMs: 1_000 });
    const { client } = await register(provider, signedOut);
    const refresh = provider.refresh(signedOut);

    await vi.advanceTimersByTimeAsync(1_000);
    await refresh;

    expect(worker.requests[0]?.signal.aborted).toBe(true);
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    // A late answer for the abandoned request changes nothing.
    worker.requests[0]?.resolve({ userId: null, flags: { newBalances: { value: true } } });
    await vi.runAllTimersAsync();
    expect(client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("cancels a stale refresh when the context changes quickly", async () => {
    const worker = createDeferredWorker();
    const provider = createProvider({ evaluate: worker.evaluate });
    const { client, setContext } = await register(provider, alice);

    const first = provider.refresh(alice);
    await setContext({ ...alice, locale: "es" });

    expect(worker.requests).toHaveLength(2);
    expect(worker.requests[0]?.signal.aborted).toBe(true);

    worker.requests[1]?.resolve({ userId: "user-alice", flags: { checkoutCopy: { value: "es" } } });
    worker.requests[0]?.resolve({ userId: "user-alice", flags: { checkoutCopy: { value: "en" } } });
    await first;
    await Promise.resolve();
    await Promise.resolve();

    expect(client.getStringValue("checkoutCopy", "control")).toBe("es");
  });

  test("joins an identical refresh and throttles foreground refreshes", async () => {
    let now = 0;
    const evaluate = vi.fn<EvaluateFeatureFlags>(() => respond({}));
    const provider = createProvider({ evaluate, now: () => now });

    await Promise.all([provider.refresh(signedOut), provider.refresh(signedOut)]);
    expect(evaluate).toHaveBeenCalledOnce();

    now = 60_000;
    await provider.refresh(signedOut, { maxAgeMs: 300_000 });
    expect(evaluate).toHaveBeenCalledOnce();

    now = 301_000;
    await provider.refresh(signedOut, { maxAgeMs: 300_000 });
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  test("waits for the session before asking the Worker", async () => {
    const evaluate = vi.fn<EvaluateFeatureFlags>(() => respond({}));
    const provider = createProvider({ evaluate });

    await provider.refresh({ ...signedOut, sessionPending: true });

    expect(evaluate).not.toHaveBeenCalled();
  });

  test("sends a persistent anonymous key only while signed out without a privacy signal", async () => {
    const { storage, values } = createStorage();

    const evaluate = vi.fn<EvaluateFeatureFlags>((request) =>
      respond({}, request.context.targetingKey === undefined ? "user-alice" : null),
    );

    await createProvider({ evaluate, storage }).refresh(signedOut);
    await createProvider({ evaluate, storage, createAnonymousId: () => "unused" }).refresh(
      signedOut,
    );
    await createProvider({ evaluate, storage }).refresh(alice);

    expect(evaluate.mock.calls.map(([request]) => request)).toEqual([
      {
        context: {
          platform: "web",
          appVersion: "1.18.0",
          locale: "en",
          targetingKey: ANONYMOUS_ID,
        },
      },
      {
        context: {
          platform: "web",
          appVersion: "1.18.0",
          locale: "en",
          targetingKey: ANONYMOUS_ID,
        },
      },
      { context: { platform: "web", appVersion: "1.18.0", locale: "en" } },
    ]);
    expect(values.get(ANONYMOUS_ID_KEY)).toBe(ANONYMOUS_ID);
  });

  test("omits the anonymous key and stores none under a privacy signal", async () => {
    const { storage, values } = createStorage();
    const evaluate = vi.fn<EvaluateFeatureFlags>(() => respond({}));

    await createProvider({ evaluate, storage, hasPrivacySignal: () => true }).refresh(signedOut);

    expect(evaluate.mock.calls[0]?.[0]).toEqual({
      context: { platform: "web", appVersion: "1.18.0", locale: "en" },
    });
    expect(values.has(ANONYMOUS_ID_KEY)).toBe(false);
  });

  test("retires the device key and its flags once a privacy signal appears", async () => {
    const { storage, values } = createStorage();
    let privacySignal = false;

    const evaluate = vi.fn<EvaluateFeatureFlags>((request) =>
      respond({ newBalances: { value: request.context.targetingKey !== undefined } }),
    );

    const provider = createProvider({ evaluate, storage, hasPrivacySignal: () => privacySignal });
    const { client } = await register(provider, signedOut);

    await provider.refresh(signedOut);
    expect(client.getBooleanValue("newBalances", false)).toBe(true);
    expect(values.get(ANONYMOUS_ID_KEY)).toBe(ANONYMOUS_ID);
    expect(values.has(ANONYMOUS_CACHE_KEY)).toBe(true);

    privacySignal = true;

    // The keyed snapshot stops serving at once, before any refresh.
    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: false,
      reason: "DEFAULT",
    });

    evaluate.mockImplementation(() => new Promise(() => {}));
    void provider.refresh(signedOut);

    expect(values.has(ANONYMOUS_ID_KEY)).toBe(false);
    expect(values.has(ANONYMOUS_CACHE_KEY)).toBe(false);
    expect(evaluate.mock.lastCall?.[0].context).not.toHaveProperty("targetingKey");

    // A relaunch with the signal still on starts without a key or the keyed flags.
    const relaunched = await register(
      createProvider({ evaluate, storage, hasPrivacySignal: () => true }),
      signedOut,
    );

    expect(relaunched.client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("erases the device key and keyed flags when a privacy signal appears mid-request", async () => {
    const { storage, values } = createStorage();
    const worker = createDeferredWorker();
    let now = 0;
    let privacySignal = false;

    const provider = createProvider({
      evaluate: worker.evaluate,
      storage,
      hasPrivacySignal: () => privacySignal,
      now: () => now,
    });

    const { client } = await register(provider, signedOut);

    // A completed keyed refresh leaves a device key, a keyed snapshot, and a refresh time.
    const seeded = provider.refresh(signedOut);

    worker.requests[0]?.resolve({ userId: null, flags: { newBalances: { value: true } } });
    await seeded;
    expect(client.getBooleanValue("newBalances", false)).toBe(true);
    expect(values.get(ANONYMOUS_ID_KEY)).toBe(ANONYMOUS_ID);
    expect(values.has(ANONYMOUS_CACHE_KEY)).toBe(true);

    const spanish = { ...signedOut, locale: "es" } satisfies FeatureFlagsAppContext;
    const refresh = provider.refresh(spanish);

    expect(worker.requests[1]?.request.context.targetingKey).toBe(ANONYMOUS_ID);

    privacySignal = true;
    worker.requests[1]?.resolve({ userId: null, flags: { newBalances: { value: true } } });
    await refresh;

    // Erased as soon as the answer settles, without waiting for another refresh.
    expect(client.getBooleanValue("newBalances", false)).toBe(false);
    expect(values.has(ANONYMOUS_ID_KEY)).toBe(false);
    expect(values.has(ANONYMOUS_CACHE_KEY)).toBe(false);

    // The refresh time for the old key is gone too: the same key, back after an opt-in,
    // is asked again instead of skipping the request as recently refreshed.
    privacySignal = false;
    now = 1;
    void provider.refresh(signedOut, { maxAgeMs: 300_000 });
    expect(worker.requests).toHaveLength(3);
    expect(worker.requests[2]?.request.context.targetingKey).toBe(ANONYMOUS_ID);
  });

  test("never serves a keyed snapshot once its device key is missing or replaced", async () => {
    const keyedSnapshot = cachedSnapshot(
      { newBalances: { value: true } },
      { mode: "anonymous", anonymousId: ANONYMOUS_ID },
    );

    const matching = createStorage({
      [ANONYMOUS_CACHE_KEY]: keyedSnapshot,
      [ANONYMOUS_ID_KEY]: ANONYMOUS_ID,
    });

    expect(
      (
        await register(createProvider({ storage: matching.storage }), signedOut)
      ).client.getBooleanDetails("newBalances", false),
    ).toMatchObject({ value: true, reason: "CACHED" });

    const missing = createStorage({ [ANONYMOUS_CACHE_KEY]: keyedSnapshot });

    expect(
      (
        await register(createProvider({ storage: missing.storage }), signedOut)
      ).client.getBooleanDetails("newBalances", false),
    ).toMatchObject({ value: false, reason: "DEFAULT" });

    const rotated = createStorage({
      [ANONYMOUS_CACHE_KEY]: keyedSnapshot,
      [ANONYMOUS_ID_KEY]: "fedcba9876543210fedcba9876543210",
    });

    expect(
      (
        await register(createProvider({ storage: rotated.storage }), signedOut)
      ).client.getBooleanDetails("newBalances", false),
    ).toMatchObject({ value: false, reason: "DEFAULT" });
  });

  test("forgets a device-keyed cache miss under a privacy signal, so an opt-in reads afresh", async () => {
    const { storage, values } = createStorage({ [ANONYMOUS_ID_KEY]: ANONYMOUS_ID });
    const worker = createDeferredWorker();
    let privacySignal = false;

    const provider = createProvider({
      evaluate: worker.evaluate,
      storage,
      hasPrivacySignal: () => privacySignal,
    });

    const { client } = await register(provider, signedOut);

    // A miss for the device-keyed target, with a request for it still out.
    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({ reason: "DEFAULT" });
    const refresh = provider.refresh(signedOut);

    expect(worker.requests[0]?.request.context.targetingKey).toBe(ANONYMOUS_ID);

    privacySignal = true;
    worker.requests[0]?.reject(new Error("offline"));
    await refresh;

    expect(values.has(ANONYMOUS_ID_KEY)).toBe(false);
    expect([...values.values()].some((value) => value.includes(ANONYMOUS_ID))).toBe(false);

    // Another tab, opted back in, restores the same key with flags evaluated for it. Had the
    // miss for that key been kept in memory, it would hide them.
    privacySignal = false;
    values.set(ANONYMOUS_ID_KEY, ANONYMOUS_ID);
    values.set(
      ANONYMOUS_CACHE_KEY,
      cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "anonymous", anonymousId: ANONYMOUS_ID },
      ),
    );

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: true,
      reason: "CACHED",
    });
  });

  test("follows a device key that is removed or replaced in storage while running", async () => {
    const ROTATED_ID = "fedcba9876543210fedcba9876543210";
    const NEW_ID = "00112233445566778899aabbccddeeff";

    const { storage, values } = createStorage({
      [ANONYMOUS_CACHE_KEY]: cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "anonymous", anonymousId: ANONYMOUS_ID },
      ),
      [ANONYMOUS_ID_KEY]: ANONYMOUS_ID,
    });

    const worker = createDeferredWorker();

    const provider = createProvider({
      evaluate: worker.evaluate,
      storage,
      createAnonymousId: () => NEW_ID,
    });

    const { client } = await register(provider, signedOut);

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: true,
      reason: "CACHED",
    });

    // Removed, say by clearing site data: the old key's flags and the old key are both gone.
    values.delete(ANONYMOUS_ID_KEY);
    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: false,
      reason: "DEFAULT",
    });
    void provider.refresh(signedOut);
    expect(worker.requests[0]?.request.context.targetingKey).toBe(NEW_ID);
    expect(values.get(ANONYMOUS_ID_KEY)).toBe(NEW_ID);

    // Replaced by another tab: its key is the one served and sent from now on.
    values.set(ANONYMOUS_ID_KEY, ROTATED_ID);
    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({ reason: "DEFAULT" });
    void provider.refresh(signedOut);
    expect(worker.requests[1]?.request.context.targetingKey).toBe(ROTATED_ID);
    expect(values.get(ANONYMOUS_ID_KEY)).toBe(ROTATED_ID);
  });

  test("tells hooks when a refresh finds the device key removed or replaced, even if it fails", async () => {
    const ROTATED_ID = "fedcba9876543210fedcba9876543210";
    const NEW_ID = "00112233445566778899aabbccddeeff";

    const { storage, values } = createStorage({
      [ANONYMOUS_CACHE_KEY]: cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "anonymous", anonymousId: ANONYMOUS_ID },
      ),
      [ANONYMOUS_ID_KEY]: ANONYMOUS_ID,
    });

    const worker = createDeferredWorker();

    const provider = createProvider({
      evaluate: worker.evaluate,
      storage,
      createAnonymousId: () => NEW_ID,
    });

    const { client } = await register(provider, signedOut);
    const changed = vi.fn<(details?: { flagsChanged?: string[] }) => void>();

    client.addHandler(ProviderEvents.ConfigurationChanged, changed);
    expect(client.getBooleanValue("newBalances", false)).toBe(true);

    // Another tab removes the key, then the foreground refresh fails.
    values.delete(ANONYMOUS_ID_KEY);
    const removed = provider.refresh(signedOut);

    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0]?.[0]).toMatchObject({ flagsChanged: ["newBalances"] });
    worker.requests[0]?.reject(new Error("503"));
    await removed;
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    // A rotated key retires what was fetched for the previous one the same way.
    const refreshed = provider.refresh(signedOut, { maxAgeMs: 0 });

    worker.requests[1]?.resolve({ userId: null, flags: { newBalances: { value: true } } });
    await refreshed;
    expect(client.getBooleanValue("newBalances", false)).toBe(true);
    changed.mockClear();

    values.set(ANONYMOUS_ID_KEY, ROTATED_ID);
    const rotated = provider.refresh(signedOut);

    expect(changed).toHaveBeenCalledOnce();
    worker.requests[2]?.reject(new Error("offline"));
    await rotated;
    expect(client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("notifies subscribers when rotating from a miss key to a cached key and when rotating mid-request", async () => {
    const SECOND_ID = "fedcba9876543210fedcba9876543210";
    const { storage, values } = createStorage({ [ANONYMOUS_ID_KEY]: ANONYMOUS_ID });
    const worker = createDeferredWorker();
    const changed = vi.fn<() => void>();

    const provider = createProvider({ evaluate: worker.evaluate, storage });
    const { client } = await register(provider, signedOut);

    client.addHandler(ProviderEvents.ConfigurationChanged, changed);

    // Miss for ANONYMOUS_ID: cache miss is recorded in memory as `null`.
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    // Another tab switches to SECOND_ID and stores a cached `true` snapshot for it.
    values.set(ANONYMOUS_ID_KEY, SECOND_ID);
    values.set(
      ANONYMOUS_CACHE_KEY,
      cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "anonymous", anonymousId: SECOND_ID },
      ),
    );

    // Foreground refresh fails offline: subscribers still learn the flag became `true`.
    const failedRefresh = provider.refresh(signedOut);
    expect(changed).toHaveBeenCalledTimes(1);
    worker.requests[0]?.reject(new Error("offline"));
    await failedRefresh;
    expect(client.getBooleanValue("newBalances", false)).toBe(true);

    // Start a request for SECOND_ID, then rotate the key while it is in flight.
    const inFlight = provider.refresh(signedOut);
    const THIRD_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    values.set(ANONYMOUS_ID_KEY, THIRD_ID);

    worker.requests[1]?.resolve({ userId: null, flags: { newBalances: { value: true } } });
    await inFlight;

    // The outdated response is discarded and subscribers are notified of the change to default `false`.
    expect(changed).toHaveBeenCalledTimes(2);
    expect(client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("an aborted previous-locale refresh does not suppress a device-key change notification", async () => {
    const SECOND_ID = "fedcba9876543210fedcba9876543210";
    const spanish = { ...signedOut, locale: "es" };
    const { storage, values } = createStorage({ [ANONYMOUS_ID_KEY]: ANONYMOUS_ID });
    const worker = createDeferredWorker();
    const changed = vi.fn<() => void>();

    const provider = createProvider({ evaluate: worker.evaluate, storage });
    const { client } = await register(provider, signedOut);

    client.addHandler(ProviderEvents.ConfigurationChanged, changed);

    // Start an English refresh, then switch to Spanish and record a miss under ANONYMOUS_ID.
    const enRefresh = provider.refresh(signedOut);
    await OpenFeature.setContext(client.metadata.domain!, spanish);
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    // Rotate the device key and populate Spanish's cache for SECOND_ID before the English abort settles.
    values.set(ANONYMOUS_ID_KEY, SECOND_ID);
    values.set(
      ANONYMOUS_CACHE_KEY,
      cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "anonymous", locale: "es", anonymousId: SECOND_ID },
      ),
    );

    worker.requests[0]?.reject(new DOMException("Aborted", "AbortError"));
    await enRefresh;

    // When Spanish's refresh fails offline, subscribers still get notified of Spanish's cached `true`.
    const esRefresh = provider.refresh(spanish);
    worker.requests.at(-1)?.reject(new Error("offline"));
    await esRefresh;

    expect(changed).toHaveBeenCalled();
    expect(client.getBooleanValue("newBalances", false)).toBe(true);
  });

  test("notifies subscribers when privacy opt-out turns a keyed miss into a cached private flag", async () => {
    let privacy = false;

    const { storage } = createStorage({
      [ANONYMOUS_ID_KEY]: ANONYMOUS_ID,
      [ANONYMOUS_CACHE_KEY]: cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "private", anonymousId: null },
      ),
    });

    const worker = createDeferredWorker();
    const changed = vi.fn<() => void>();

    const provider = createProvider({
      evaluate: worker.evaluate,
      storage,
      hasPrivacySignal: () => privacy,
    });

    const { client } = await register(provider, signedOut);

    client.addHandler(ProviderEvents.ConfigurationChanged, changed);

    // Keyed mode misses the `private` cache and records `null` -> `false`.
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    // Turning on privacy opt-out retires the keyed miss and exposes the cached `private` `true` flag.
    privacy = true;
    const offlineRefresh = provider.refresh(signedOut);
    worker.requests[0]?.reject(new Error("offline"));
    await offlineRefresh;

    expect(changed).toHaveBeenCalledOnce();
    expect(client.getBooleanValue("newBalances", false)).toBe(true);
  });

  test("adopts a device key another tab stores after this one failed to store its own", async () => {
    const STORED_ID = "fedcba9876543210fedcba9876543210";
    const { storage, values } = createStorage();
    let failWrites = true;
    const worker = createDeferredWorker();

    const provider = createProvider({
      evaluate: worker.evaluate,
      storage: {
        ...storage,
        setItem: (key, value) => {
          if (failWrites && key === ANONYMOUS_ID_KEY) throw new Error("QuotaExceededError");
          storage.setItem(key, value);
        },
      },
      createAnonymousId: () => ANONYMOUS_ID,
    });

    await register(provider, signedOut);
    void provider.refresh(signedOut);

    // The write failed, so the key lives in memory only for now.
    expect(values.has(ANONYMOUS_ID_KEY)).toBe(false);
    expect(worker.requests.at(-1)?.request.context.targetingKey).toBe(ANONYMOUS_ID);

    // Another tab stores a valid key: storage is the source of truth again.
    failWrites = false;
    values.set(ANONYMOUS_ID_KEY, STORED_ID);
    void provider.refresh(signedOut);
    expect(worker.requests.at(-1)?.request.context.targetingKey).toBe(STORED_ID);

    // So removing it later is followed too, minting a new key that is stored this time.
    values.delete(ANONYMOUS_ID_KEY);
    void provider.refresh(signedOut);
    expect(worker.requests.at(-1)?.request.context.targetingKey).toBe(ANONYMOUS_ID);
    expect(values.get(ANONYMOUS_ID_KEY)).toBe(ANONYMOUS_ID);
  });

  test("keeps healthy cached flags offline when a sibling entry is malformed", async () => {
    const stored = cachedSnapshot({ newBalances: { value: true } }).replace(
      '"flags":{',
      '"flags":{"checkoutCopy":{"value":{"not":"a flag value"},"reason":42},',
    );

    expect(stored).toContain('"checkoutCopy"');

    const { storage } = createStorage({ [ALICE_CACHE_KEY]: stored });

    const { client } = await register(
      createProvider({ storage, evaluate: () => Promise.reject(new Error("offline")) }),
      alice,
    );

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: true,
      reason: "CACHED",
    });
    expect(client.getStringDetails("checkoutCopy", "control")).toMatchObject({
      value: "control",
      reason: "DEFAULT",
    });
  });

  test("ignores a cached snapshot from another version, language, platform, or privacy mode", async () => {
    for (const targeting of [
      { appVersion: "1.17.0" },
      { locale: "es" },
      { platform: "ios" },
      { appVersion: null },
    ]) {
      const { storage } = createStorage({
        [ALICE_CACHE_KEY]: cachedSnapshot({ newBalances: { value: true } }, targeting),
      });

      const { client } = await register(createProvider({ storage }), alice);

      expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
        value: false,
        reason: "DEFAULT",
      });
    }

    const { storage } = createStorage({
      [ANONYMOUS_CACHE_KEY]: cachedSnapshot(
        { newBalances: { value: true } },
        { mode: "anonymous", anonymousId: ANONYMOUS_ID },
      ),
      [ANONYMOUS_ID_KEY]: ANONYMOUS_ID,
    });

    const keyed = await register(createProvider({ storage }), signedOut);

    expect(keyed.client.getBooleanValue("newBalances", false)).toBe(true);

    const optedOut = await register(
      createProvider({ storage, hasPrivacySignal: () => true }),
      signedOut,
    );

    expect(optedOut.client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("switches to defaults when the language changes, until that language's refresh lands", async () => {
    const worker = createDeferredWorker();
    const { storage } = createStorage();
    const provider = createProvider({ evaluate: worker.evaluate, storage });
    const { client, setContext } = await register(provider, alice);

    const first = provider.refresh(alice);
    worker.requests[0]?.resolve({ userId: "user-alice", flags: { newBalances: { value: true } } });
    await first;
    expect(client.getBooleanValue("newBalances", false)).toBe(true);

    await setContext({ ...alice, locale: "es" });
    expect(client.getBooleanValue("newBalances", false)).toBe(false);

    worker.requests[1]?.resolve({ userId: "user-alice", flags: { newBalances: { value: true } } });
    await vi.waitFor(() => expect(client.getBooleanValue("newBalances", false)).toBe(true));

    // After an offline relaunch in English again, the Spanish snapshot in storage doesn't apply.
    const relaunched = await register(createProvider({ storage }), alice);

    expect(relaunched.client.getBooleanValue("newBalances", false)).toBe(false);
  });

  test("rejects object values of the wrong shape and keeps returned objects immutable", async () => {
    let flags: FeatureFlagsResponse["flags"] = {
      receiptLimits: { value: { perMinute: "5" } },
    };

    const { storage } = createStorage({
      [ALICE_CACHE_KEY]: cachedSnapshot({ receiptLimits: { value: { perMinute: 9, extra: [] } } }),
    });

    const provider = createProvider({
      evaluate: () => respond(flags, "user-alice"),
      storage,
    });

    const { client } = await register(provider, alice);

    // The schema's output is served, so unknown keys are stripped.
    expect(client.getObjectValue("receiptLimits", { perMinute: 1 })).toEqual({ perMinute: 9 });

    await provider.refresh(alice);
    expect(client.getObjectDetails("receiptLimits", { perMinute: 1 })).toMatchObject({
      value: { perMinute: 1 },
      reason: "ERROR",
      errorCode: "TYPE_MISMATCH",
    });

    flags = { receiptLimits: { value: { perMinute: 5, models: ["gemma"] } } };
    await provider.refresh(alice, { maxAgeMs: 0 });

    const value = client.getObjectValue<{ perMinute: number; models: string[] }>("receiptLimits", {
      perMinute: 1,
      models: [],
    });

    expect(() => {
      value.perMinute = 99;
    }).toThrow(TypeError);
    expect(() => value.models.push("other")).toThrow(TypeError);
    expect(client.getObjectValue("receiptLimits", { perMinute: 1 })).toEqual({
      perMinute: 5,
      models: ["gemma"],
    });
    expect(Object.isFrozen(testFlags.receiptLimits.defaultValue)).toBe(true);
  });

  test("reports a failed Worker evaluation as an error and never caches it", async () => {
    const { storage, values } = createStorage();

    const provider = createProvider({
      storage,
      evaluate: () =>
        respond(
          {
            newBalances: { value: false, reason: "ERROR", errorCode: ErrorCode.PARSE_ERROR },
            checkoutCopy: { value: "treatment", reason: "SPLIT" },
          },
          "user-alice",
        ),
    });

    const { client } = await register(provider, alice);

    await provider.refresh(alice);

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: false,
      reason: "ERROR",
      errorCode: "PARSE_ERROR",
    });

    const cached = JSON.parse(values.get(ALICE_CACHE_KEY) ?? "null");

    expect(Object.keys(cached.flags)).toEqual(["checkoutCopy"]);

    const relaunched = await register(createProvider({ storage }), alice);

    expect(relaunched.client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: false,
      reason: "DEFAULT",
    });
    expect(relaunched.client.getStringDetails("checkoutCopy", "control")).toMatchObject({
      value: "treatment",
      reason: "CACHED",
    });
  });

  test("treats an ERROR reason without an error code as a failure that is never cached", async () => {
    const { storage, values } = createStorage();

    const provider = createProvider({
      storage,
      evaluate: () =>
        respond(
          {
            newBalances: { value: true, reason: "ERROR" },
            checkoutCopy: { value: "treatment", reason: "SPLIT" },
          },
          "user-alice",
        ),
    });

    const { client } = await register(provider, alice);

    await provider.refresh(alice);

    expect(client.getBooleanDetails("newBalances", false)).toMatchObject({
      value: false,
      reason: "ERROR",
      errorCode: "GENERAL",
    });
    expect(Object.keys(JSON.parse(values.get(ALICE_CACHE_KEY) ?? "null").flags)).toEqual([
      "checkoutCopy",
    ]);

    // Even a stored one, as an older build might have written, is never served as CACHED.
    const { storage: stored } = createStorage({
      [ALICE_CACHE_KEY]: cachedSnapshot({ newBalances: { value: true, reason: "ERROR" } }),
    });

    expect(
      (await register(createProvider({ storage: stored }), alice)).client.getBooleanDetails(
        "newBalances",
        false,
      ),
    ).toMatchObject({ value: false, reason: "DEFAULT" });
  });

  test("serves an object flag's schema output and validates it once, live and from the cache", async () => {
    type Limits = { perMinute: number };

    // Idempotent: clamping a clamped value changes nothing, so it can't drift between hops.
    const clamp = vi.fn<(value: Limits) => Limits>((value) => ({
      perMinute: Math.min(value.perMinute, 100),
    }));

    const registry = defineFeatureFlags({
      receiptLimits: {
        type: "object",
        schema: z.object({ perMinute: z.number() }).transform(clamp),
        defaultValue: { perMinute: 1 },
        description: "Object with a clamping schema.",
      },
    });

    const { storage } = createStorage();

    const liveProvider = createProvider({
      registry,
      storage,
      evaluate: () => respond({ receiptLimits: { value: { perMinute: 200 } } }, "user-alice"),
    });

    const live = await register(liveProvider, alice);

    clamp.mockClear();
    await liveProvider.refresh(alice);

    expect(live.client.getObjectValue("receiptLimits", { perMinute: 1 })).toEqual({
      perMinute: 100,
    });
    expect(live.client.getObjectValue("receiptLimits", { perMinute: 1 })).toEqual({
      perMinute: 100,
    });
    // Once to parse, once to check the output parses to itself; reads never run it again.
    expect(clamp).toHaveBeenCalledTimes(2);

    clamp.mockClear();

    const hydrated = await register(createProvider({ registry, storage }), alice);

    expect(hydrated.client.getObjectDetails("receiptLimits", { perMinute: 1 })).toMatchObject({
      value: { perMinute: 100 },
      reason: "CACHED",
    });
    expect(hydrated.client.getObjectValue("receiptLimits", { perMinute: 1 })).toEqual({
      perMinute: 100,
    });
    expect(clamp).toHaveBeenCalledTimes(2);
  });

  test("emits ConfigurationChanged when a reason, error, or nested value changes", async () => {
    let flags: FeatureFlagsResponse["flags"] = {
      newBalances: { value: true, variant: "on" },
      receiptLimits: { value: { perMinute: 5, models: ["a", "b"] } },
    };

    const { storage } = createStorage({
      [ALICE_CACHE_KEY]: cachedSnapshot(flags),
    });

    const provider = createProvider({ storage, evaluate: () => respond(flags, "user-alice") });
    const { client } = await register(provider, alice);
    const changes: Array<string[] | undefined> = [];

    client.addHandler(ProviderEvents.ConfigurationChanged, (details) => {
      changes.push(details?.flagsChanged);
    });

    // Same values, but CACHED becomes STATIC.
    await provider.refresh(alice);

    // Same values with keys in another order: nothing changed.
    flags = {
      newBalances: { value: true, variant: "on" },
      receiptLimits: { value: { models: ["a", "b"], perMinute: 5 } },
    };
    await provider.refresh(alice);

    // A nested edit.
    flags = {
      newBalances: { value: true, variant: "on" },
      receiptLimits: { value: { perMinute: 5, models: ["a", "c"] } },
    };
    await provider.refresh(alice);

    // The same fallback value, now as a failed evaluation.
    flags = {
      newBalances: { value: false, reason: "ERROR", errorCode: ErrorCode.GENERAL },
      receiptLimits: { value: { perMinute: 5, models: ["a", "c"] } },
    };
    await provider.refresh(alice);

    expect(changes).toEqual([["newBalances", "receiptLimits"], ["receiptLimits"], ["newBalances"]]);
  });

  test("an empty registry stores nothing and never asks the Worker", async () => {
    const { storage, values } = createStorage();
    const evaluate = vi.fn<EvaluateFeatureFlags>(() => respond({}));

    const provider = createProvider({
      evaluate,
      registry: defineFeatureFlags({}),
      storage,
    });

    const { setContext } = await register(provider, signedOut);

    await provider.refresh(signedOut);
    await setContext(alice);
    await provider.refresh(alice, { maxAgeMs: 0 });

    expect(evaluate).not.toHaveBeenCalled();
    expect(values.size).toBe(0);
  });

  test.each([
    { privacySignal: false, kept: [ANONYMOUS_ID_KEY, ANONYMOUS_CACHE_KEY, ALICE_CACHE_KEY] },
    // Under DNT or GPC, the key and keyed snapshot an earlier build stored are still erased.
    { privacySignal: true, kept: [ALICE_CACHE_KEY] },
  ])(
    "an empty registry with privacy signal $privacySignal keeps exactly $kept",
    async ({ privacySignal, kept }) => {
      const { storage, values } = createStorage({
        [ANONYMOUS_ID_KEY]: ANONYMOUS_ID,
        [ANONYMOUS_CACHE_KEY]: cachedSnapshot(
          { newBalances: { value: true } },
          { mode: "anonymous", anonymousId: ANONYMOUS_ID },
        ),
        [ALICE_CACHE_KEY]: cachedSnapshot({ newBalances: { value: true } }),
      });

      const evaluate = vi.fn<EvaluateFeatureFlags>(() => respond({}));

      const provider = createProvider({
        evaluate,
        registry: defineFeatureFlags({}),
        storage,
        hasPrivacySignal: () => privacySignal,
      });

      await register(provider, signedOut);
      await provider.refresh(signedOut);

      expect(evaluate).not.toHaveBeenCalled();
      expect([...values.keys()].sort()).toEqual([...kept].sort());
      expect(values.get(ALICE_CACHE_KEY)).toBe(cachedSnapshot({ newBalances: { value: true } }));
    },
  );

  test("reports evaluation pending while the first Worker response for a cold context is in flight", async () => {
    const { storage } = createStorage();
    let resolveEvaluate: ((response: FeatureFlagsResponse) => void) | undefined;

    const evaluate = vi.fn<EvaluateFeatureFlags>(
      () =>
        new Promise((resolve) => {
          resolveEvaluate = resolve;
        }),
    );

    const provider = createProvider({ evaluate, storage });
    const pendingChanges = vi.fn<() => void>();
    const unsubscribe = provider.subscribePendingChange(pendingChanges);

    // An unavailable/unknown session without an active flag request must not block forever.
    expect(provider.isEvaluationPending({ sessionPending: true })).toBe(false);
    expect(provider.isEvaluationPending(alice)).toBe(false);

    await register(provider, alice);

    const refreshPromise = provider.refresh(alice);

    expect(provider.isEvaluationPending(alice)).toBe(true);
    expect(pendingChanges).toHaveBeenCalledTimes(1);

    resolveEvaluate?.({
      userId: "alice",
      flags: { newBalances: { value: true } },
    });

    await refreshPromise;

    expect(provider.isEvaluationPending(alice)).toBe(false);
    expect(pendingChanges).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
