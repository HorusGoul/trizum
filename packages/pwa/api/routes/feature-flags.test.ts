import { HTTPException } from "hono/http-exception";
import { describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { featureFlagsResponseSchema } from "../../src/lib/api/featureFlagsContract";
import { clientFeatureFlags } from "../../src/lib/featureFlags/clientFlags";
import { defineFeatureFlags, type FeatureFlagRegistry } from "../../src/lib/featureFlags/registry";
import type { ApiEnv } from "../env";
import { createFeatureFlagEvaluator } from "../featureFlags";
import { buildFeatureFlagEvaluationContext, createFeatureFlagsRoute } from "./feature-flags";

const testFlags = defineFeatureFlags({
  newBalances: {
    type: "boolean",
    defaultValue: false,
    description: "A boolean flag.",
  },
  checkoutCopy: {
    type: "string",
    defaultValue: "control",
    description: "A string flag.",
  },
  syncBatchSize: {
    type: "number",
    defaultValue: 10,
    description: "A number flag.",
  },
  receiptLimits: {
    type: "object",
    schema: z.object({ perMinute: z.number(), models: z.array(z.string()) }),
    defaultValue: { perMinute: 1, models: ["base"] },
    description: "An object flag.",
  },
});

const ANONYMOUS_KEY = "anon_0123456789abcdef";

interface FakeFlag {
  value: unknown;
  /** Deliberately loose: a binding can return malformed details. */
  variant?: unknown;
  reason?: unknown;
}

/**
 * A stand-in for the Worker's `Flagship` binding. Every evaluation records its
 * key and context, so tests can see exactly what reached Flagship.
 */
function createFakeFlagship(
  flags: Record<string, FakeFlag>,
  { fail = false }: { fail?: boolean } = {},
) {
  const calls: Array<{ flagKey: string; context: FlagshipEvaluationContext | undefined }> = [];

  async function details<T>(
    flagKey: string,
    defaultValue: T,
    context?: FlagshipEvaluationContext,
  ): Promise<FlagshipEvaluationDetails<T>> {
    calls.push({ flagKey, context });
    await Promise.resolve();

    if (fail) throw new Error(`Flagship unavailable for ${String(context?.targetingKey)}`);

    const flag = flags[flagKey];

    if (!flag) {
      return { flagKey, value: defaultValue, reason: "ERROR", errorCode: "FLAG_NOT_FOUND" };
    }

    // SAFETY: The fake returns whatever the test configured, including wrong types on purpose.
    return {
      flagKey,
      value: flag.value as T,
      variant: flag.variant as string | undefined,
      reason: flag.reason as string | undefined,
    };
  }

  async function value<T>(flagKey: string, defaultValue: T, context?: FlagshipEvaluationContext) {
    return (await details(flagKey, defaultValue, context)).value;
  }

  const binding: Flagship = {
    get: (flagKey, defaultValue, context) => value(flagKey, defaultValue, context),
    getBooleanValue: value,
    getStringValue: value,
    getNumberValue: value,
    getObjectValue: value,
    getBooleanDetails: details,
    getStringDetails: details,
    getNumberDetails: details,
    getObjectDetails: details,
  };

  return { binding, calls };
}

const allFlagsOn = {
  newBalances: { value: true, variant: "on", reason: "TARGETING_MATCH" },
  checkoutCopy: { value: "treatment", variant: "b", reason: "SPLIT" },
  syncBatchSize: { value: 50, variant: "large", reason: "STATIC" },
  receiptLimits: { value: { perMinute: 5, models: ["gemma", "clef"] }, variant: "v2" },
} satisfies Record<keyof typeof testFlags, FakeFlag>;

function postFlags({
  body = { context: { platform: "web" } },
  rawBody = JSON.stringify(body),
  country,
  registry = testFlags,
  env = {},
  headers = {},
  userId = null,
  authenticate = async () => userId,
}: {
  body?: unknown;
  rawBody?: string;
  country?: string;
  registry?: FeatureFlagRegistry;
  env?: Partial<ApiEnv>;
  headers?: Record<string, string>;
  userId?: string | null;
  authenticate?: () => Promise<string | null>;
} = {}) {
  const request = new Request("https://trizum.test/", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: rawBody,
  });

  if (country !== undefined) {
    // workerd attaches `cf` to incoming requests; Node's Request has no such field.
    Object.defineProperty(request, "cf", { value: { country, city: "Madrid" } });
  }

  // SAFETY: The route reads only FLAGS from the environment; authentication is injected.
  return createFeatureFlagsRoute({ authenticate, registry }).fetch(request, env as ApiEnv, {
    waitUntil: vi.fn<ExecutionContext["waitUntil"]>(),
    passThroughOnException: vi.fn<ExecutionContext["passThroughOnException"]>(),
    props: {},
  });
}

async function readFlags(response: Response) {
  return featureFlagsResponseSchema.parse(await response.json());
}

describe("feature flags Worker route", () => {
  test("serves the update cutoff and Worker build version together", async () => {
    const { binding, calls } = createFakeFlagship({ forceUpdateUpToVersion: { value: "1.15.0" } });

    const response = await postFlags({
      body: { context: { platform: "android", appVersion: "1.14.0" } },
      env: { FLAGS: binding },
      registry: clientFeatureFlags,
    });

    expect(await readFlags(response)).toMatchObject({
      latestVersion: import.meta.env.VITE_APP_VERSION,
      flags: { forceUpdateUpToVersion: { value: "1.15.0" } },
    });
    expect(calls).toContainEqual({
      flagKey: "forceUpdateUpToVersion",
      context: { authenticated: false, platform: "android", appVersion: "1.14.0" },
    });
  });

  test("evaluates every value type through OpenFeature and Flagship", async () => {
    const { binding } = createFakeFlagship(allFlagsOn);
    const response = await postFlags({ env: { FLAGS: binding } });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await readFlags(response)).toEqual({
      userId: null,
      latestVersion: import.meta.env.VITE_APP_VERSION,
      flags: {
        newBalances: { value: true, variant: "on", reason: "TARGETING_MATCH" },
        checkoutCopy: { value: "treatment", variant: "b", reason: "SPLIT" },
        syncBatchSize: { value: 50, variant: "large", reason: "STATIC" },
        receiptLimits: { value: { perMinute: 5, models: ["gemma", "clef"] }, variant: "v2" },
      },
    });
  });

  test("evaluates only the client allowlist, never server-only flags", async () => {
    const { binding, calls } = createFakeFlagship({
      ...allFlagsOn,
      internalKillSwitch: { value: true },
    });

    const response = await postFlags({ env: { FLAGS: binding } });
    const { flags } = await readFlags(response);

    expect(Object.keys(flags).toSorted((a, b) => a.localeCompare(b))).toEqual([
      "checkoutCopy",
      "newBalances",
      "receiptLimits",
      "syncBatchSize",
    ]);
    expect(calls.map(({ flagKey }) => flagKey)).not.toContain("internalKillSwitch");
  });

  test("rejects requested flag keys and unknown context attributes", async () => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);

    for (const rawBody of [
      "",
      "{not json",
      ...[
        { context: { platform: "web" }, flags: ["internalKillSwitch"] },
        { context: { platform: "web", userId: "someone-else" } },
        { context: { platform: "web", partyId: "4NMNnkCyS5Ln5QuRKdNoqrsGmBNM" } },
        { context: { platform: "windows" } },
        { context: { platform: "web", appVersion: "latest" } },
        { context: { platform: "web", locale: "fr" } },
        { context: { platform: "web", targetingKey: "short" } },
        { context: { platform: "web", targetingKey: "user:0123456789abcdef" } },
        {},
      ].map((body) => JSON.stringify(body)),
    ]) {
      const response = await postFlags({ rawBody, env: { FLAGS: binding } });

      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toEqual({ error: "Invalid feature flag context." });
    }

    expect(calls).toEqual([]);
  });

  test.each([
    undefined,
    "text/plain",
    "application/x-www-form-urlencoded",
    "application/vnd.example.v2+json",
    "application/problem+json",
  ])("rejects a %s body with a JSON 415", async (contentType) => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);

    const request = new Request("https://trizum.test/", {
      method: "POST",
      body: JSON.stringify({ context: { platform: "web" } }),
    });

    if (contentType) request.headers.set("Content-Type", contentType);
    else request.headers.delete("Content-Type");

    // SAFETY: The route reads only FLAGS from the environment; authentication is injected.
    const response = await createFeatureFlagsRoute({
      authenticate: async () => null,
      registry: testFlags,
    }).fetch(request, { FLAGS: binding } as ApiEnv, {
      waitUntil: vi.fn<ExecutionContext["waitUntil"]>(),
      passThroughOnException: vi.fn<ExecutionContext["passThroughOnException"]>(),
      props: {},
    });

    expect(response.status).toBe(415);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Expected an application/json body." });
    expect(calls).toEqual([]);
  });

  test("accepts application/json with parameters", async () => {
    const { binding } = createFakeFlagship(allFlagsOn);

    for (const contentType of ["application/json; charset=utf-8", "Application/JSON"]) {
      const response = await postFlags({
        env: { FLAGS: binding },
        headers: { "Content-Type": contentType },
      });

      expect(response.status).toBe(200);
    }
  });

  test("answers Hono's own 415 as the documented JSON 415", async () => {
    const app = createFeatureFlagsRoute({ authenticate: async () => null, registry: testFlags });

    // A stand-in for Hono's JSON validator rejecting a media type after the route's own check.
    app.post("/hono-415", () => {
      throw new HTTPException(415);
    });

    // SAFETY: The handler above reads nothing from the environment.
    const response = await app.request(
      "/hono-415",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      {} as ApiEnv,
    );

    expect(response.status).toBe(415);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Expected an application/json body." });
  });

  test("targets a signed-out device by its anonymous key", async () => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);

    const response = await postFlags({
      body: {
        context: {
          platform: "android",
          appVersion: "1.18.0",
          locale: "es",
          targetingKey: ANONYMOUS_KEY,
        },
      },
      env: { FLAGS: binding },
    });

    expect((await readFlags(response)).userId).toBeNull();
    expect(calls).toHaveLength(4);

    for (const { context } of calls) {
      expect(context).toEqual({
        authenticated: false,
        platform: "android",
        appVersion: "1.18.0",
        locale: "es",
        targetingKey: `anon:${ANONYMOUS_KEY}`,
      });
    }
  });

  test("namespaces a signed-out key that copies an account ID, so it never targets that account", async () => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);
    const accountId = "Xq3vT9bLmN2pR7sK4wYz8cDf";

    await postFlags({
      body: { context: { platform: "web", targetingKey: accountId } },
      env: { FLAGS: binding },
    });

    expect(calls.map(({ context }) => context?.targetingKey)).toEqual(
      Array.from({ length: 4 }, () => `anon:${accountId}`),
    );

    calls.length = 0;
    await postFlags({ env: { FLAGS: binding }, userId: accountId });

    expect(calls.map(({ context }) => context?.targetingKey)).toEqual(
      Array.from({ length: 4 }, () => `user:${accountId}`),
    );
  });

  test.each<Record<string, string>>([{ DNT: "1" }, { "Sec-GPC": "1" }])(
    "ignores a signed-out key when the request carries %o",
    async (privacyHeaders) => {
      const { binding, calls } = createFakeFlagship(allFlagsOn);

      const response = await postFlags({
        body: { context: { platform: "web", targetingKey: ANONYMOUS_KEY } },
        env: { FLAGS: binding },
        headers: privacyHeaders,
      });

      expect(response.status).toBe(200);
      expect(calls).toHaveLength(4);

      for (const { context } of calls) {
        expect(context).toEqual({ authenticated: false, platform: "web" });
      }

      // A verified account still targets by its ID: the signal concerns device tracking.
      calls.length = 0;
      await postFlags({
        env: { FLAGS: binding },
        headers: privacyHeaders,
        userId: "verified-user",
      });

      expect(calls.every(({ context }) => context?.targetingKey === "user:verified-user")).toBe(
        true,
      );
    },
  );

  test("targets a signed-in account by its verified ID, ignoring the client's key", async () => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);

    const response = await postFlags({
      body: { context: { platform: "ios", targetingKey: ANONYMOUS_KEY } },
      env: { FLAGS: binding },
      userId: "verified-user",
    });

    expect((await readFlags(response)).userId).toBe("verified-user");

    for (const { context } of calls) {
      expect(context).toEqual({
        authenticated: true,
        platform: "ios",
        targetingKey: "user:verified-user",
      });
    }
  });

  test("adds the edge's country and ignores malformed ones", async () => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);

    await postFlags({ country: "ES", env: { FLAGS: binding } });
    expect(calls.every(({ context }) => context?.country === "ES")).toBe(true);

    calls.length = 0;
    await postFlags({ country: "T1-not-a-country", env: { FLAGS: binding } });
    expect(calls.every(({ context }) => context && !("country" in context))).toBe(true);
  });

  test("serves defaults when the Flagship binding is not configured", async () => {
    const response = await postFlags();

    expect(response.status).toBe(200);
    expect(await readFlags(response)).toEqual({
      userId: null,
      latestVersion: import.meta.env.VITE_APP_VERSION,
      flags: {
        newBalances: { value: false, reason: "DEFAULT" },
        checkoutCopy: { value: "control", reason: "DEFAULT" },
        syncBatchSize: { value: 10, reason: "DEFAULT" },
        receiptLimits: { value: { perMinute: 1, models: ["base"] }, reason: "DEFAULT" },
      },
    });
  });

  test("serves defaults when the binding throws, without exposing its error", async () => {
    const { binding } = createFakeFlagship(allFlagsOn, { fail: true });

    const response = await postFlags({
      body: { context: { platform: "web", targetingKey: ANONYMOUS_KEY } },
      env: { FLAGS: binding },
    });

    expect(response.status).toBe(200);

    const text = await response.text();

    expect(text).not.toContain(ANONYMOUS_KEY);
    expect(featureFlagsResponseSchema.parse(JSON.parse(text)).flags).toEqual({
      newBalances: { value: false, reason: "ERROR", errorCode: "GENERAL" },
      checkoutCopy: { value: "control", reason: "ERROR", errorCode: "GENERAL" },
      syncBatchSize: { value: 10, reason: "ERROR", errorCode: "GENERAL" },
      receiptLimits: {
        value: { perMinute: 1, models: ["base"] },
        reason: "ERROR",
        errorCode: "GENERAL",
      },
    });
  });

  test("serves defaults for missing and wrongly typed flags, and disabled flags' variation", async () => {
    const { binding } = createFakeFlagship({
      newBalances: { value: "yes", variant: "on" },
      checkoutCopy: { value: "treatment", variant: "b", reason: "DISABLED" },
      syncBatchSize: { value: { size: 50 } },
    });

    const { flags } = await readFlags(await postFlags({ env: { FLAGS: binding } }));

    expect(flags).toEqual({
      newBalances: { value: false, reason: "ERROR", errorCode: "TYPE_MISMATCH" },
      checkoutCopy: { value: "treatment", variant: "b", reason: "DISABLED" },
      syncBatchSize: { value: 10, reason: "ERROR", errorCode: "TYPE_MISMATCH" },
      receiptLimits: {
        value: { perMinute: 1, models: ["base"] },
        reason: "ERROR",
        errorCode: "FLAG_NOT_FOUND",
      },
    });
  });

  test("serves a disabled flag's default variation over the registry default", async () => {
    const registry = defineFeatureFlags({
      killSwitch: { type: "boolean", defaultValue: true, description: "On unless disabled." },
    });

    const { binding } = createFakeFlagship({
      killSwitch: { value: false, variant: "off", reason: "DISABLED" },
    });

    expect(
      await createFeatureFlagEvaluator(binding).evaluateAll(registry, { authenticated: false }),
    ).toEqual({ killSwitch: { value: false, variant: "off", reason: "DISABLED" } });
  });

  test("validates a disabled flag's variation like any other value", async () => {
    const { binding } = createFakeFlagship({
      ...allFlagsOn,
      newBalances: { value: "off", variant: "off", reason: "DISABLED" },
      receiptLimits: { value: { perMinute: "5" }, variant: "off", reason: "DISABLED" },
      syncBatchSize: { value: 0, variant: 7, reason: "DISABLED" },
    });

    const { flags } = await readFlags(await postFlags({ env: { FLAGS: binding } }));

    expect(flags).toEqual({
      newBalances: { value: false, reason: "ERROR", errorCode: "TYPE_MISMATCH" },
      checkoutCopy: { value: "treatment", variant: "b", reason: "SPLIT" },
      syncBatchSize: { value: 10, reason: "ERROR", errorCode: "PARSE_ERROR" },
      receiptLimits: {
        value: { perMinute: 1, models: ["base"] },
        reason: "ERROR",
        errorCode: "TYPE_MISMATCH",
      },
    });
  });

  test("serves the registry default for a disabled flag without a value", async () => {
    const { binding } = createFakeFlagship({
      ...allFlagsOn,
      checkoutCopy: { value: undefined, reason: "DISABLED" },
    });

    const { flags } = await readFlags(await postFlags({ env: { FLAGS: binding } }));

    expect(flags.checkoutCopy).toEqual({ value: "control", reason: "DISABLED" });
  });

  test("keeps concurrent disabled evaluations on one binding apart", async () => {
    const registry = defineFeatureFlags({
      first: { type: "string", defaultValue: "default", description: "Disabled." },
      second: { type: "string", defaultValue: "default", description: "Disabled." },
      third: { type: "string", defaultValue: "default", description: "Enabled." },
    });

    const { binding } = createFakeFlagship({
      first: { value: "first-off", variant: "a", reason: "DISABLED" },
      second: { value: "second-off", variant: "b", reason: "DISABLED" },
      third: { value: "on", variant: "c", reason: "STATIC" },
    });

    expect(
      await createFeatureFlagEvaluator(binding).evaluateAll(registry, { authenticated: false }),
    ).toEqual({
      first: { value: "first-off", variant: "a", reason: "DISABLED" },
      second: { value: "second-off", variant: "b", reason: "DISABLED" },
      third: { value: "on", variant: "c", reason: "STATIC" },
    });
  });

  test("rejects object values that don't match the flag's schema", async () => {
    for (const value of [
      [{ perMinute: 5, models: ["gemma"] }],
      { perMinute: "5", models: ["gemma"] },
      { perMinute: 5 },
    ]) {
      const { binding } = createFakeFlagship({ receiptLimits: { value, variant: "broken" } });
      const { flags } = await readFlags(await postFlags({ env: { FLAGS: binding } }));

      expect(flags.receiptLimits).toEqual({
        value: { perMinute: 1, models: ["base"] },
        reason: "ERROR",
        errorCode: "TYPE_MISMATCH",
      });
    }
  });

  test("contains malformed details to their own flag", async () => {
    const { binding } = createFakeFlagship({
      ...allFlagsOn,
      newBalances: { value: true, variant: 7, reason: "SPLIT" },
      syncBatchSize: { value: 50, reason: { nested: true } },
    });

    const response = await postFlags({ env: { FLAGS: binding } });

    expect(response.status).toBe(200);
    expect((await readFlags(response)).flags).toEqual({
      newBalances: { value: false, reason: "ERROR", errorCode: "PARSE_ERROR" },
      checkoutCopy: { value: "treatment", variant: "b", reason: "SPLIT" },
      syncBatchSize: { value: 10, reason: "ERROR", errorCode: "PARSE_ERROR" },
      receiptLimits: { value: { perMinute: 5, models: ["gemma", "clef"] }, variant: "v2" },
    });
  });

  test("treats an ERROR reason without an error code as a failure", async () => {
    const { binding } = createFakeFlagship({
      ...allFlagsOn,
      newBalances: { value: true, reason: "ERROR" },
    });

    const { flags } = await readFlags(await postFlags({ env: { FLAGS: binding } }));

    expect(flags.newBalances).toEqual({ value: false, reason: "ERROR", errorCode: "GENERAL" });
    expect(flags.checkoutCopy).toEqual({ value: "treatment", variant: "b", reason: "SPLIT" });
  });

  test("contains a schema that throws to its own flag", async () => {
    const registry = defineFeatureFlags({
      ...testFlags,
      receiptLimits: {
        ...testFlags.receiptLimits,
        schema: testFlags.receiptLimits.schema.refine((value) => {
          if (value.perMinute > 1) throw new Error("Validator bug");

          return true;
        }),
      },
    });

    const { binding } = createFakeFlagship(allFlagsOn);

    // SAFETY: The route reads only FLAGS from the environment; authentication is injected.
    const response = await createFeatureFlagsRoute({
      authenticate: async () => null,
      registry,
    }).fetch(
      new Request("https://trizum.test/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: { platform: "web" } }),
      }),
      { FLAGS: binding } as ApiEnv,
      {
        waitUntil: vi.fn<ExecutionContext["waitUntil"]>(),
        passThroughOnException: vi.fn<ExecutionContext["passThroughOnException"]>(),
        props: {},
      },
    );

    expect(response.status).toBe(200);
    expect((await readFlags(response)).flags).toEqual({
      newBalances: { value: true, variant: "on", reason: "TARGETING_MATCH" },
      checkoutCopy: { value: "treatment", variant: "b", reason: "SPLIT" },
      syncBatchSize: { value: 50, variant: "large", reason: "STATIC" },
      receiptLimits: {
        value: { perMinute: 1, models: ["base"] },
        reason: "ERROR",
        errorCode: "TYPE_MISMATCH",
      },
    });
  });

  test("sends an object flag's schema output, which must be idempotent", async () => {
    type ReceiptLimits = { perMinute: number; models: string[] };

    const sortModels = vi.fn<(value: ReceiptLimits) => ReceiptLimits>((value) => ({
      ...value,
      models: value.models.toSorted(),
    }));

    const registry = defineFeatureFlags({
      receiptLimits: {
        type: "object",
        schema: z
          .object({ perMinute: z.number(), models: z.array(z.string()) })
          .transform(sortModels),
        defaultValue: { perMinute: 1, models: ["base"] },
        description: "An object flag with an idempotent transform.",
      },
    });

    sortModels.mockClear();

    const { binding } = createFakeFlagship(allFlagsOn);

    // The app parses what it receives again, and gets the same value back.
    expect(
      await createFeatureFlagEvaluator(binding).evaluateAll(registry, { authenticated: false }),
    ).toEqual({
      receiptLimits: { value: { perMinute: 5, models: ["clef", "gemma"] }, variant: "v2" },
    });

    // A transform that changes its own output would grow on every hop, so it is never registered.
    expect(() =>
      defineFeatureFlags({
        receiptLimits: {
          type: "object",
          schema: z
            .object({ perMinute: z.number(), models: z.array(z.string()) })
            .transform((value) => ({ ...value, perMinute: value.perMinute * 60 })),
          defaultValue: { perMinute: 1, models: ["base"] },
          description: "An object flag with a transform that isn't idempotent.",
        },
      }),
    ).toThrow('The default of feature flag "receiptLimits" does not match its schema');
  });

  test("returns 503 instead of anonymous flags when the session check fails", async () => {
    const { binding, calls } = createFakeFlagship(allFlagsOn);

    const response = await postFlags({
      authenticate: () => Promise.reject(new Error("D1 unavailable")),
      env: { FLAGS: binding },
    });

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Feature flags are unavailable." });
    expect(calls).toEqual([]);
  });
});

describe("Worker feature flag evaluator", () => {
  test("keeps concurrent requests on their own bindings", async () => {
    const first = createFakeFlagship({ checkoutCopy: { value: "first" } });
    const second = createFakeFlagship({ checkoutCopy: { value: "second" } });
    const context = { authenticated: false, platform: "web" };
    const definition = testFlags.checkoutCopy;

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        createFeatureFlagEvaluator(index % 2 === 0 ? first.binding : second.binding).evaluate(
          "checkoutCopy",
          definition,
          context,
        ),
      ),
    );

    expect(results.map(({ value }) => value)).toEqual(
      Array.from({ length: 20 }, (_, index) => (index % 2 === 0 ? "first" : "second")),
    );
    expect(first.calls).toHaveLength(10);
    expect(second.calls).toHaveLength(10);
  });

  test("evaluates server-only flags through the same layer", async () => {
    const serverOnly = defineFeatureFlags({
      receiptModel: { type: "string", defaultValue: "gemma", description: "Server only." },
    });

    const { binding } = createFakeFlagship({ receiptModel: { value: "clef", variant: "b" } });

    expect(
      await createFeatureFlagEvaluator(binding).evaluateAll(serverOnly, {
        authenticated: true,
        targetingKey: "user-1",
      }),
    ).toEqual({ receiptModel: { value: "clef", variant: "b" } });
    expect(
      await createFeatureFlagEvaluator(undefined).evaluate(
        "receiptModel",
        serverOnly.receiptModel,
        {},
      ),
    ).toEqual({ value: "gemma", reason: "DEFAULT" });
  });

  test("builds a flat context from server facts and validated hints", () => {
    expect(
      buildFeatureFlagEvaluationContext({
        clientContext: { platform: "web", locale: "en" },
        country: undefined,
        privacySignal: false,
        userId: null,
      }),
    ).toEqual({ authenticated: false, platform: "web", locale: "en" });
  });
});
