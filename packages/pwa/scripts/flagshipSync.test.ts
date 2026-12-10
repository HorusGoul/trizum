import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import {
  buildDesiredFlagshipFlags,
  defineFlagshipFlagStates,
  type FeatureFlagRegistries,
} from "../src/lib/featureFlags/flagshipConfig.ts";
import { defineFeatureFlags, type FeatureFlagJson } from "../src/lib/featureFlags/registry.ts";
import {
  createFlagshipApiClient,
  formatFlagshipSyncError,
  formatFlagshipSyncSummary,
  parseDesiredFlagshipFlags,
  parseFlagshipSyncArgs,
  parseJsonc,
  planFlagshipSync,
  readFlagshipTarget,
  remoteFlagshipFlagSchema,
  runFlagshipSync,
  serializeDesiredFlagshipFlags,
  type FlagshipSyncOptions,
  type RemoteFlagshipFlag,
} from "./flagshipSync.ts";

const API_TOKEN = "secret-token-value";
const ACCOUNT_ID = "account";
const APP_ID = "app";
const FLAGS_URL = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/flagship/apps/${APP_ID}/flags`;

const NORMAL: FlagshipSyncOptions = { createOnly: false, prune: false };
const CREATE_ONLY: FlagshipSyncOptions = { createOnly: true, prune: false };
const PRUNE: FlagshipSyncOptions = { createOnly: false, prune: true };

const client = defineFeatureFlags({
  newBalances: { type: "boolean", defaultValue: false, description: "New balances." },
  betaBanner: { type: "boolean", defaultValue: true, description: "Beta banner." },
  theme: { type: "string", defaultValue: "light", description: "Theme." },
  receiptLimits: {
    type: "object",
    schema: z.object({ perMinute: z.number(), burst: z.number() }),
    defaultValue: { perMinute: 1, burst: 2 },
    description: "Receipt limits.",
  },
});

const server = defineFeatureFlags({
  syncBatchSize: { type: "number", defaultValue: 50, description: "Sync batch size." },
});

const registries = { client, server } satisfies FeatureFlagRegistries;

const defaultDesired = buildDesiredFlagshipFlags(
  registries,
  defineFlagshipFlagStates(registries, {}),
);

function remoteFlag(overrides: Partial<RemoteFlagshipFlag> & { key: string }): RemoteFlagshipFlag {
  const desired = defaultDesired.find((flag) => flag.key === overrides.key);

  return {
    description: desired?.description ?? "Manual.",
    enabled: desired?.enabled ?? true,
    default_variation: desired?.default_variation ?? "off",
    variations: { ...(desired?.variations ?? { off: false, on: true }) },
    rules: [],
    metadata: { ...(desired?.metadata ?? {}) },
    ...overrides,
  };
}

/** The remote state after a sync of the default desired flags. */
function syncedRemote() {
  return defaultDesired.map((flag) => remoteFlag({ key: flag.key }));
}

interface FakeFlagshipResponse {
  success: boolean;
  result: RemoteFlagshipFlag | RemoteFlagshipFlag[] | null;
  result_info?: { cursor: string | null };
  errors?: { code: number; message: string }[];
}

interface RecordedRequest {
  method: string;
  url: string;
  authorization: string | null;
  body: RemoteFlagshipFlag | undefined;
  /** The raw JSON body of a `PATCH`, exactly as sent. */
  patch?: unknown;
}

const flagPatchSchema = z.strictObject({ metadata: z.record(z.string(), z.json()) });

/**
 * An in-memory Flagship flags API. It serves `pageSize` flags per page,
 * rejects a create for a key it has with `409` and a request for a missing key
 * with `404`, and records every request. `afterList` runs once, after the
 * first full listing, to stand in for a concurrent edit.
 */
function createFakeFlagship(
  initial: RemoteFlagshipFlag[],
  {
    pageSize = 100,
    afterList,
  }: { pageSize?: number; afterList?: (flags: Map<string, RemoteFlagshipFlag>) => void } = {},
) {
  const flags = new Map(initial.map((flag) => [flag.key, structuredClone(flag)]));
  const requests: RecordedRequest[] = [];
  let listed = false;

  const respond = (body: FakeFlagshipResponse, status = 200) => Response.json(body, { status });

  const fail = (status: number, message: string) =>
    respond({ success: false, result: null, errors: [{ code: status, message }] }, status);

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const method = request.method;

    const body =
      method === "POST" || method === "PUT"
        ? remoteFlagshipFlagSchema.parse(await request.json())
        : undefined;

    const patch: unknown = method === "PATCH" ? await request.json() : undefined;

    requests.push({
      method,
      url: url.toString(),
      authorization: request.headers.get("authorization"),
      body,
      patch,
    });

    const key = decodeURIComponent(url.pathname.split("/flags/")[1] ?? "");

    if (method === "GET" && key) {
      const flag = flags.get(key);

      return flag ? respond({ success: true, result: flag }) : fail(404, "Flag not found");
    }

    if (method === "GET") {
      const all = [...flags.values()];
      const offset = Number(url.searchParams.get("cursor") ?? 0);
      const next = offset + pageSize;

      if (next >= all.length && !listed) {
        listed = true;
        // Runs after this page is sliced, so the edit isn't in the listing.
        const page = all.slice(offset, next);

        afterList?.(flags);

        return respond({ success: true, result: page, result_info: { cursor: null } });
      }

      return respond({
        success: true,
        result: all.slice(offset, next),
        result_info: { cursor: next < all.length ? String(next) : null },
      });
    }

    if (method === "POST" && body) {
      if (flags.has(body.key)) return fail(409, "Flag already exists");

      flags.set(body.key, body);

      return respond({ success: true, result: body });
    }

    if (!flags.has(key)) return fail(404, "Flag not found");

    if (method === "PUT" && body) {
      flags.set(key, body);

      return respond({ success: true, result: body });
    }

    if (method === "PATCH") {
      const existing = flags.get(key);

      const changed = remoteFlagshipFlagSchema.parse({
        ...existing,
        ...flagPatchSchema.parse(patch),
      });

      flags.set(key, changed);

      return respond({ success: true, result: changed });
    }

    flags.delete(key);

    return respond({ success: true, result: null });
  };

  return { fetch, flags, requests };
}

function sync(
  fake: ReturnType<typeof createFakeFlagship>,
  options: FlagshipSyncOptions,
  { desired = defaultDesired, dryRun = false } = {},
) {
  return runFlagshipSync({
    client: createFlagshipApiClient({
      accountId: ACCOUNT_ID,
      appId: APP_ID,
      apiToken: API_TOKEN,
      fetch: fake.fetch,
    }),
    desired,
    options,
    dryRun,
  });
}

describe("runFlagshipSync", () => {
  test("creates missing boolean, string, number, and object flags with their default states", async () => {
    const fake = createFakeFlagship([]);

    const result = await sync(fake, NORMAL);

    expect(result.applied).toBe(true);
    expect(fake.requests.map((request) => request.method)).toEqual([
      "GET",
      "POST",
      "POST",
      "POST",
      "POST",
      "POST",
    ]);
    expect(fake.requests.every((request) => request.authorization === `Bearer ${API_TOKEN}`)).toBe(
      true,
    );
    expect(fake.requests[1]).toMatchObject({
      url: FLAGS_URL,
      body: {
        key: "newBalances",
        description: "New balances.",
        enabled: true,
        default_variation: "off",
        variations: { off: false, on: true },
        rules: [],
        metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
      },
    });
    expect(fake.flags.get("betaBanner")?.default_variation).toBe("on");
    expect(fake.flags.get("theme")?.variations).toEqual({ default: "light" });
    expect(fake.flags.get("receiptLimits")?.variations).toEqual({
      default: { perMinute: 1, burst: 2 },
    });
    expect(fake.flags.get("syncBatchSize")).toMatchObject({
      variations: { default: 50 },
      metadata: { managedBy: "trizum-flagship-sync", scope: "server" },
    });

    // A second run finds nothing to do.
    const again = await sync(fake, NORMAL);

    expect(again.plan.actions.every((action) => action.type === "unchanged")).toBe(true);
  });

  test("creates flags with overridden states", async () => {
    const fake = createFakeFlagship([]);

    const desired = buildDesiredFlagshipFlags(
      registries,
      defineFlagshipFlagStates(registries, {
        newBalances: {
          enabled: false,
          rules: [
            {
              conditions: [
                {
                  logical_operator: "AND",
                  clauses: [
                    { attribute: "platform", operator: "equals", value: "ios" },
                    { attribute: "appVersion", operator: "greater_than_or_equals", value: "2.0.0" },
                  ],
                },
              ],
              serve_variation: "on",
              rollout: { percentage: 50 },
            },
          ],
        },
        theme: { variations: { light: "light", dark: "dark" }, default_variation: "dark" },
      }),
    );

    await sync(fake, NORMAL, { desired });

    expect(fake.flags.get("newBalances")).toMatchObject({
      enabled: false,
      rules: [
        {
          priority: 1,
          serve_variation: "on",
          rollout: { percentage: 50 },
          conditions: [{ logical_operator: "AND" }],
        },
      ],
    });
    expect(fake.flags.get("theme")).toMatchObject({
      default_variation: "dark",
      variations: { light: "light", dark: "dark" },
    });
  });

  test.each<[string, Partial<RemoteFlagshipFlag>]>([
    ["enabled", { enabled: false }],
    ["default_variation", { default_variation: "on" }],
    ["variations", { variations: { off: false, on: true, extra: true } }],
    ["description", { description: "Old description." }],
    [
      "rules",
      {
        rules: [{ priority: 1, conditions: [], serve_variation: "on", rollout: { percentage: 5 } }],
      },
    ],
    ["metadata", { metadata: { scope: "server" } }],
  ])("replaces a flag whose %s changed, keeping unmanaged metadata", async (field, change) => {
    const fake = createFakeFlagship(
      syncedRemote().map((flag) =>
        flag.key === "newBalances"
          ? {
              ...flag,
              ...change,
              metadata: { ...flag.metadata, owner: "growth", ...change.metadata },
            }
          : flag,
      ),
    );

    const result = await sync(fake, NORMAL);

    expect(result.plan.actions).toContainEqual(
      expect.objectContaining({ type: "update", key: "newBalances", changes: [field] }),
    );
    expect(fake.requests.filter((request) => request.method !== "GET")).toEqual([
      expect.objectContaining({ method: "PUT", url: `${FLAGS_URL}/newBalances` }),
    ]);
    expect(fake.flags.get("newBalances")).toEqual({
      key: "newBalances",
      description: "New balances.",
      enabled: true,
      default_variation: "off",
      variations: { off: false, on: true },
      rules: [],
      metadata: { owner: "growth", managedBy: "trizum-flagship-sync", scope: "client" },
    });
  });

  test("treats reordered keys, rules, and server-added fields as unchanged", () => {
    const desired = buildDesiredFlagshipFlags(
      registries,
      defineFlagshipFlagStates(registries, {
        newBalances: {
          rules: [
            {
              conditions: [{ attribute: "a", operator: "equals", value: 1 }],
              serve_variation: "on",
            },
            { conditions: [], serve_variation: "on", rollout: { percentage: 10 } },
          ],
        },
      }),
    );

    const remote = syncedRemote().map((flag): RemoteFlagshipFlag => {
      if (flag.key === "receiptLimits") {
        return { ...flag, variations: { default: { burst: 2, perMinute: 1 } } };
      }

      if (flag.key === "newBalances") {
        return {
          ...flag,
          variations: { on: true, off: false },
          updated_at: "2026-12-01T00:00:00Z",
          rules: [
            { serve_variation: "on", rollout: { percentage: 10 }, conditions: [], priority: 2 },
            {
              conditions: [{ value: 1, operator: "equals", attribute: "a" }],
              priority: 1,
              serve_variation: "on",
            },
          ],
        };
      }

      return { ...flag, description: flag.description, metadata: { ...flag.metadata, note: "x" } };
    });

    const plan = planFlagshipSync(desired, remote, NORMAL);

    expect(plan.conflicts).toEqual([]);
    expect(plan.actions.every((action) => action.type === "unchanged")).toBe(true);
  });

  test("treats the default rollout attribute and reordered AND/OR clauses as unchanged", () => {
    const desired = buildDesiredFlagshipFlags(
      registries,
      defineFlagshipFlagStates(registries, {
        newBalances: {
          rules: [
            {
              conditions: [
                { attribute: "platform", operator: "equals", value: "ios" },
                {
                  logical_operator: "OR",
                  clauses: [
                    { attribute: "country", operator: "equals", value: "ES" },
                    {
                      logical_operator: "AND",
                      clauses: [
                        { attribute: "locale", operator: "starts_with", value: "es" },
                        { attribute: "appVersion", operator: "has", value: "2" },
                      ],
                    },
                  ],
                },
              ],
              serve_variation: "on",
              rollout: { percentage: 10 },
            },
          ],
        },
      }),
    );

    const remote = syncedRemote().map((flag): RemoteFlagshipFlag =>
      flag.key === "newBalances"
        ? {
            ...flag,
            rules: [
              {
                priority: 1,
                serve_variation: "on",
                rollout: { percentage: 10, attribute: "targetingKey" },
                conditions: [
                  {
                    logical_operator: "OR",
                    clauses: [
                      {
                        logical_operator: "AND",
                        clauses: [
                          { attribute: "appVersion", operator: "has", value: "2" },
                          { attribute: "locale", operator: "starts_with", value: "es" },
                        ],
                      },
                      { attribute: "country", operator: "equals", value: "ES" },
                    ],
                  },
                  { attribute: "platform", operator: "equals", value: "ios" },
                ],
              },
            ],
          }
        : flag,
    );

    expect(planFlagshipSync(desired, remote, NORMAL).actions).toContainEqual({
      type: "unchanged",
      key: "newBalances",
    });

    // A different rollout attribute is still a change.
    const otherAttribute = remote.map((flag) =>
      flag.key === "newBalances"
        ? {
            ...flag,
            rules: flag.rules.map((rule) => ({
              ...rule,
              rollout: { percentage: 10, attribute: "userId" },
            })),
          }
        : flag,
    );

    expect(planFlagshipSync(desired, otherAttribute, NORMAL).actions).toContainEqual(
      expect.objectContaining({ type: "update", key: "newBalances", changes: ["rules"] }),
    );
  });

  test("with --create-only, creates missing flags and defers changes to existing ones", async () => {
    const fake = createFakeFlagship(
      syncedRemote()
        .filter((flag) => flag.key !== "theme")
        .map((flag) => (flag.key === "newBalances" ? { ...flag, enabled: false } : flag)),
    );

    const result = await sync(fake, CREATE_ONLY);

    expect(result.plan.actions).toContainEqual({
      type: "deferred-update",
      key: "newBalances",
      changes: ["enabled"],
    });
    expect(fake.requests.filter((request) => request.method !== "GET")).toEqual([
      expect.objectContaining({ method: "POST", body: expect.objectContaining({ key: "theme" }) }),
    ]);
    expect(fake.flags.get("newBalances")?.enabled).toBe(false);
    expect(formatFlagshipSyncSummary(result, false)).toContain(
      "~ newBalances: would update enabled on merge to main (deferred)",
    );
  });

  test("fails on a remote type mismatch before writing anything, in every mode", async () => {
    for (const [options, dryRun] of [
      [NORMAL, false],
      [CREATE_ONLY, false],
      [NORMAL, true],
    ] as const) {
      const fake = createFakeFlagship(
        syncedRemote()
          .filter((flag) => flag.key !== "theme")
          .map((flag) =>
            flag.key === "syncBatchSize" ? { ...flag, variations: { default: "50" } } : flag,
          ),
      );

      const result = await sync(fake, options, { dryRun });

      expect(result.applied).toBe(false);
      expect(result.plan.conflicts).toEqual([
        { type: "type-mismatch", key: "syncBatchSize", expected: "number", actual: "string" },
      ]);
      expect(fake.requests.map((request) => request.method)).toEqual(["GET"]);
    }
  });

  test("reports mixed remote variation types as a mismatch", () => {
    const remote = syncedRemote().map((flag) =>
      flag.key === "newBalances" ? { ...flag, variations: { off: false, on: "yes" } } : flag,
    );

    expect(planFlagshipSync(defaultDesired, remote, NORMAL).conflicts).toEqual([
      {
        type: "type-mismatch",
        key: "newBalances",
        expected: "boolean",
        actual: "mixed (boolean, string)",
      },
    ]);
  });

  test("with --dry-run, only lists flags", async () => {
    const fake = createFakeFlagship(
      syncedRemote().map((flag) => (flag.key === "theme" ? { ...flag, enabled: false } : flag)),
    );

    const result = await sync(fake, NORMAL, { dryRun: true });

    expect(result.applied).toBe(false);
    expect(result.plan.actions).toContainEqual(
      expect.objectContaining({ type: "update", key: "theme" }),
    );
    expect(fake.requests.map((request) => request.method)).toEqual(["GET"]);
    expect(formatFlagshipSyncSummary(result, true)).toContain("~ theme: would update enabled");
  });

  test("with --prune, deletes only flags this sync manages", async () => {
    const fake = createFakeFlagship([
      ...syncedRemote(),
      remoteFlag({
        key: "retiredFlag",
        metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
      }),
      remoteFlag({ key: "dashboardFlag", metadata: { owner: "ops" } }),
      remoteFlag({ key: "bareFlag", metadata: null }),
    ]);

    const result = await sync(fake, PRUNE);

    expect(fake.requests.filter((request) => request.method !== "GET")).toEqual([
      expect.objectContaining({ method: "DELETE", url: `${FLAGS_URL}/retiredFlag` }),
    ]);
    expect([...fake.flags.keys()]).toContain("dashboardFlag");
    expect(result.plan.actions).toContainEqual({
      type: "orphan",
      key: "dashboardFlag",
      managed: false,
    });
    expect(result.plan.actions).toContainEqual({ type: "orphan", key: "bareFlag", managed: false });
  });

  test("without --prune, reports managed orphans without deleting them", async () => {
    const fake = createFakeFlagship([
      ...syncedRemote(),
      remoteFlag({
        key: "retiredFlag",
        metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
      }),
    ]);

    const result = await sync(fake, NORMAL);

    expect(result.plan.actions).toContainEqual({
      type: "orphan",
      key: "retiredFlag",
      managed: true,
    });
    expect(fake.requests.map((request) => request.method)).toEqual(["GET"]);
  });

  test("never claims a dashboard flag, so --prune can't delete it after its key leaves code", async () => {
    // A flag created in the dashboard before the registry declared the same key.
    const fake = createFakeFlagship([
      ...syncedRemote().filter((flag) => flag.key !== "theme"),
      remoteFlag({
        key: "theme",
        description: "Dashboard theme.",
        variations: { default: "dark" },
        default_variation: "default",
        metadata: { owner: "design" },
      }),
    ]);

    const first = await sync(fake, NORMAL);

    expect(first.plan.actions).toContainEqual(
      expect.objectContaining({ type: "update", key: "theme" }),
    );
    expect(fake.flags.get("theme")?.metadata).toEqual({ owner: "design", scope: "client" });

    // The key leaves the registry, and a later sync prunes.
    const withoutTheme = defaultDesired.filter((flag) => flag.key !== "theme");
    const second = await sync(fake, PRUNE, { desired: withoutTheme });

    expect(second.plan.actions).toContainEqual({ type: "orphan", key: "theme", managed: false });
    expect(fake.flags.has("theme")).toBe(true);
    expect(fake.requests.some((request) => request.method === "DELETE")).toBe(false);
  });

  test("keeps a dashboard flag's own preview metadata when updating it", async () => {
    const fake = createFakeFlagship(
      syncedRemote().map((flag) =>
        flag.key === "theme"
          ? { ...flag, description: "Old.", metadata: { scope: "client", preview: "sales-demo" } }
          : flag,
      ),
    );

    const result = await sync(fake, NORMAL);

    expect(result.plan.actions).toContainEqual(
      expect.objectContaining({ type: "update", key: "theme", changes: ["description"] }),
    );
    expect(fake.flags.get("theme")).toMatchObject({
      description: "Theme.",
      metadata: { scope: "client", preview: "sales-demo" },
    });

    const again = await sync(fake, NORMAL);

    expect(again.plan.actions).toContainEqual({ type: "unchanged", key: "theme" });
  });

  test("keeps managedBy on flags it created when updating them", async () => {
    const fake = createFakeFlagship(
      syncedRemote().map((flag) => (flag.key === "theme" ? { ...flag, enabled: false } : flag)),
    );

    await sync(fake, NORMAL);

    expect(fake.flags.get("theme")?.metadata).toEqual({
      managedBy: "trizum-flagship-sync",
      scope: "client",
    });
  });

  describe("when Flagship changes during a sync", () => {
    const addTheme =
      (theme: Partial<RemoteFlagshipFlag>) => (flags: Map<string, RemoteFlagshipFlag>) => {
        flags.set("theme", remoteFlag({ key: "theme", ...theme }));
      };

    const withoutTheme = () => syncedRemote().filter((flag) => flag.key !== "theme");

    test("treats a create that loses a race to an identical flag as unchanged", async () => {
      const fake = createFakeFlagship(withoutTheme(), { afterList: addTheme({}) });

      const result = await sync(fake, NORMAL);

      expect(result.applied).toBe(true);
      expect(result.plan.actions).toContainEqual({ type: "unchanged", key: "theme" });
      expect(fake.requests.filter((request) => request.method !== "GET")).toEqual([
        expect.objectContaining({ method: "POST" }),
      ]);
    });

    test("updates a flag another sync created first with a different state", async () => {
      const fake = createFakeFlagship(withoutTheme(), {
        afterList: addTheme({ enabled: false, metadata: { managedBy: "trizum-flagship-sync" } }),
      });

      const result = await sync(fake, NORMAL);

      expect(result.plan.actions).toContainEqual(
        expect.objectContaining({ type: "update", key: "theme", changes: ["enabled", "metadata"] }),
      );
      expect(fake.flags.get("theme")).toMatchObject({
        enabled: true,
        metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
      });
    });

    test("with --create-only, defers a flag another sync created first", async () => {
      const fake = createFakeFlagship(withoutTheme(), { afterList: addTheme({ enabled: false }) });

      const result = await sync(fake, CREATE_ONLY);

      expect(result.plan.actions).toContainEqual({
        type: "deferred-update",
        key: "theme",
        changes: ["enabled"],
      });
      expect(fake.requests.filter((request) => request.method !== "GET")).toEqual([
        expect.objectContaining({ method: "POST" }),
      ]);
      expect(fake.flags.get("theme")?.enabled).toBe(false);
    });

    test.each([
      ["a full sync", NORMAL],
      ["--create-only", CREATE_ONLY],
    ] as const)(
      "with %s, reports a type mismatch on a racing flag and still syncs the rest",
      async (_name, options) => {
        // newBalances is created before theme, receiptLimits after it.
        const fake = createFakeFlagship(
          withoutTheme().filter(
            (flag) => flag.key !== "newBalances" && flag.key !== "receiptLimits",
          ),
          { afterList: addTheme({ variations: { default: 1 } }) },
        );

        const result = await sync(fake, options);

        expect(result.plan.conflicts).toEqual([
          { type: "type-mismatch", key: "theme", expected: "string", actual: "number" },
        ]);
        expect(result.plan.actions.some((action) => action.key === "theme")).toBe(false);
        expect(fake.flags.get("theme")?.variations).toEqual({ default: 1 });
        expect(fake.flags.has("newBalances")).toBe(true);
        expect(fake.flags.get("receiptLimits")?.variations).toEqual({
          default: { perMinute: 1, burst: 2 },
        });
        expect(result.plan.actions).toContainEqual(
          expect.objectContaining({ type: "create", key: "receiptLimits" }),
        );
        expect(formatFlagshipSyncSummary(result, false)).toContain(
          "! theme: Flagship variations are number, but the registry declares string",
        );
      },
    );

    /**
     * `fake`, except that the first `times` creates of `key` fail with `409`
     * without storing it, as if a competing flag was deleted right after.
     */
    function withVanishingConflict(
      fake: ReturnType<typeof createFakeFlagship>,
      key: string,
      times: number,
    ) {
      let conflicts = 0;

      const fetch: typeof globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);

        if (request.method === "POST" && conflicts < times) {
          const body = remoteFlagshipFlagSchema.parse(await request.clone().json());

          if (body.key === key) {
            conflicts++;
            fake.requests.push({
              method: "POST",
              url: request.url,
              authorization: request.headers.get("authorization"),
              body,
            });

            return Response.json(
              { success: false, result: null, errors: [{ code: 409, message: "Flag exists" }] },
              { status: 409 },
            );
          }
        }

        return fake.fetch(request);
      };

      return { ...fake, fetch };
    }

    const withoutThemeOrReceiptLimits = () =>
      withoutTheme().filter((flag) => flag.key !== "receiptLimits");

    test("retries a create once when the conflicting flag is gone by the re-read", async () => {
      const fake = createFakeFlagship(withoutThemeOrReceiptLimits());

      const result = await sync(withVanishingConflict(fake, "theme", 1), NORMAL);

      expect(result.applied).toBe(true);
      expect(result.plan.conflicts).toEqual([]);
      expect(result.plan.actions).toContainEqual(
        expect.objectContaining({ type: "create", key: "theme" }),
      );
      expect(fake.flags.get("theme")?.variations).toEqual({ default: "light" });
      // receiptLimits comes after theme, and still syncs.
      expect(fake.flags.get("receiptLimits")?.variations).toEqual({
        default: { perMinute: 1, burst: 2 },
      });
      expect(
        fake.requests
          .filter((request) => request.method !== "GET" || request.url === `${FLAGS_URL}/theme`)
          .map((request) => `${request.method} ${request.body?.key ?? request.url}`),
      ).toEqual(["POST theme", `GET ${FLAGS_URL}/theme`, "POST theme", "POST receiptLimits"]);
    });

    test("fails when a create conflicts again after its retry", async () => {
      const fake = createFakeFlagship(withoutThemeOrReceiptLimits());

      await expect(sync(withVanishingConflict(fake, "theme", 2), NORMAL)).rejects.toThrow(
        "failed with 409",
      );
      expect(
        fake.requests.filter((request) => request.method === "POST").map((r) => r.body?.key),
      ).toEqual(["theme", "theme"]);
      expect(fake.flags.has("theme")).toBe(false);
    });

    /**
     * `fake`, except that before each create of `key` the `n`th time (from 1),
     * `beforeCreate(n, flags)` runs, to stand in for a competing sync.
     */
    function withCompetingCreate(
      fake: ReturnType<typeof createFakeFlagship>,
      key: string,
      beforeCreate: (attempt: number, flags: Map<string, RemoteFlagshipFlag>) => void,
    ) {
      let attempts = 0;

      const fetch: typeof globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);

        if (request.method === "POST") {
          const body = remoteFlagshipFlagSchema.parse(await request.clone().json());

          if (body.key === key) beforeCreate(++attempts, fake.flags);
        }

        return fake.fetch(request);
      };

      return { ...fake, fetch };
    }

    test("fails on a second 409 even when the flag exists by then", async () => {
      const fake = createFakeFlagship(withoutThemeOrReceiptLimits());

      // The first create conflicts with a flag deleted right after; the retry
      // conflicts with one that stays.
      const racing = withCompetingCreate(
        withVanishingConflict(fake, "theme", 1),
        "theme",
        (attempt, flags) => {
          if (attempt === 2) flags.set("theme", remoteFlag({ key: "theme" }));
        },
      );

      await expect(sync(racing, NORMAL)).rejects.toThrow("failed with 409");
      expect(
        fake.requests
          .filter((request) => request.method !== "GET" || request.url === `${FLAGS_URL}/theme`)
          .map((request) => `${request.method} ${request.body?.key ?? request.url}`),
      ).toEqual(["POST theme", `GET ${FLAGS_URL}/theme`, "POST theme"]);
      expect(fake.flags.has("receiptLimits")).toBe(false);
    });

    test("creates a flag gone before its update, re-planning it on a 409", async () => {
      // theme and syncBatchSize both need an update; theme comes first.
      const fake = createFakeFlagship(
        syncedRemote().map((flag) =>
          flag.key === "theme" || flag.key === "syncBatchSize" ? { ...flag, enabled: false } : flag,
        ),
        { afterList: (flags) => flags.delete("theme") },
      );

      // Another sync creates theme, disabled, just before this one does.
      const racing = withCompetingCreate(fake, "theme", (_attempt, flags) =>
        flags.set("theme", remoteFlag({ key: "theme", enabled: false })),
      );

      const result = await sync(racing, NORMAL);

      expect(result.applied).toBe(true);
      expect(result.plan.actions).toContainEqual(
        expect.objectContaining({ type: "update", key: "theme", changes: ["enabled"] }),
      );
      expect(
        fake.requests
          .filter((request) => request.method !== "GET" || request.url === `${FLAGS_URL}/theme`)
          .map((request) => `${request.method} ${request.body?.key ?? request.url}`),
      ).toEqual([
        `GET ${FLAGS_URL}/theme`,
        "POST theme",
        `GET ${FLAGS_URL}/theme`,
        "PUT theme",
        "PUT syncBatchSize",
      ]);
      expect(fake.flags.get("theme")?.enabled).toBe(true);
      expect(fake.flags.get("syncBatchSize")?.enabled).toBe(true);
    });

    test("keeps metadata added after the listing when it updates a flag", async () => {
      const fake = createFakeFlagship(
        syncedRemote().map((flag) => (flag.key === "theme" ? { ...flag, enabled: false } : flag)),
        {
          afterList: (flags) => {
            const theme = flags.get("theme");

            if (theme)
              flags.set("theme", { ...theme, metadata: { ...theme.metadata, owner: "ops" } });
          },
        },
      );

      await sync(fake, NORMAL);

      expect(fake.flags.get("theme")).toMatchObject({
        enabled: true,
        metadata: { managedBy: "trizum-flagship-sync", scope: "client", owner: "ops" },
      });
    });

    test("skips an update when the flag already matches by the time it writes", async () => {
      const fake = createFakeFlagship(
        syncedRemote().map((flag) => (flag.key === "theme" ? { ...flag, enabled: false } : flag)),
        { afterList: addTheme({}) },
      );

      const result = await sync(fake, NORMAL);

      expect(result.plan.actions).toContainEqual({ type: "unchanged", key: "theme" });
      expect(fake.requests.some((request) => request.method === "PUT")).toBe(false);
    });

    test("doesn't delete a flag whose managedBy was removed after the listing", async () => {
      const fake = createFakeFlagship(
        [
          ...syncedRemote(),
          remoteFlag({
            key: "retiredFlag",
            metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
          }),
        ],
        {
          afterList: (flags) => {
            flags.set(
              "retiredFlag",
              remoteFlag({ key: "retiredFlag", metadata: { owner: "ops" } }),
            );
          },
        },
      );

      const result = await sync(fake, PRUNE);

      expect(fake.flags.has("retiredFlag")).toBe(true);
      expect(fake.requests.some((request) => request.method === "DELETE")).toBe(false);
      expect(result.plan.actions).toContainEqual({
        type: "orphan",
        key: "retiredFlag",
        managed: false,
      });
    });

    test("skips deleting a flag that is already gone", async () => {
      const fake = createFakeFlagship(
        [
          ...syncedRemote(),
          remoteFlag({
            key: "retiredFlag",
            metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
          }),
        ],
        { afterList: (flags) => flags.delete("retiredFlag") },
      );

      const result = await sync(fake, PRUNE);

      expect(fake.requests.some((request) => request.method === "DELETE")).toBe(false);
      expect(result.plan.actions.some((action) => action.key === "retiredFlag")).toBe(false);
    });
  });

  test("rejects merged metadata over Flagship's limits before writing", async () => {
    const crowded = Object.fromEntries(Array.from({ length: 32 }, (_, index) => [`k${index}`, 1]));

    const fake = createFakeFlagship(
      syncedRemote().map((flag) =>
        flag.key === "theme" ? { ...flag, enabled: false, metadata: crowded } : flag,
      ),
    );

    await expect(sync(fake, NORMAL)).rejects.toThrow('Flag "theme" metadata has more than 32');
    expect(fake.requests.map((request) => request.method)).toEqual(["GET"]);

    const large = createFakeFlagship(
      syncedRemote().map((flag) =>
        flag.key === "theme"
          ? { ...flag, enabled: false, metadata: { note: "x".repeat(2048) } }
          : flag,
      ),
    );

    await expect(sync(large, NORMAL)).rejects.toThrow("larger than 2048 bytes");
  });

  test.each([
    ["a null result", { success: true, result: null }],
    ["no result", { success: true }],
  ])("fails without writing when the listing has %s", async (_name, body) => {
    const methods: string[] = [];

    const fetch: typeof globalThis.fetch = async (input, init) => {
      methods.push(new Request(input, init).method);

      return Response.json(body);
    };

    await expect(
      runFlagshipSync({
        client: createFlagshipApiClient({
          accountId: ACCOUNT_ID,
          appId: APP_ID,
          apiToken: API_TOKEN,
          fetch,
        }),
        desired: defaultDesired,
        options: NORMAL,
        dryRun: false,
      }),
    ).rejects.toThrow("unexpected shape");
    expect(methods).toEqual(["GET"]);
  });

  test("rejects --create-only with --prune", async () => {
    await expect(sync(createFakeFlagship([]), { createOnly: true, prune: true })).rejects.toThrow(
      "--create-only and --prune can't be combined",
    );
    expect(() => planFlagshipSync([], [], { createOnly: true, prune: true })).toThrow(
      "can't be combined",
    );
  });

  test("rejects a desired key listed twice", () => {
    expect(() => planFlagshipSync([defaultDesired[0], defaultDesired[0]], [], NORMAL)).toThrow(
      'Feature flag "newBalances" is defined more than once',
    );
  });
});

describe("pull request previews", () => {
  const mainRegistries = {
    client: defineFeatureFlags({
      existingOnMain: { type: "boolean", defaultValue: false, description: "On main." },
      missingOnMain: { type: "boolean", defaultValue: false, description: "On main, not synced." },
    }),
    server: defineFeatureFlags({}),
  } satisfies FeatureFlagRegistries;

  const prRegistries = {
    client: defineFeatureFlags({
      existingOnMain: { type: "boolean", defaultValue: false, description: "On main." },
      missingOnMain: { type: "boolean", defaultValue: false, description: "On main, not synced." },
      brandNewFlag: { type: "boolean", defaultValue: false, description: "New in the PR." },
    }),
    server: defineFeatureFlags({}),
  } satisfies FeatureFlagRegistries;

  const onMain = buildDesiredFlagshipFlags(
    mainRegistries,
    defineFlagshipFlagStates(mainRegistries, {}),
  );

  const trustedForCreate = new Map(onMain.map((flag) => [flag.key, flag]));

  // The PR's flags, as main's sync reads them back from --export-desired.
  const fromPr = parseDesiredFlagshipFlags(
    serializeDesiredFlagshipFlags(
      buildDesiredFlagshipFlags(
        prRegistries,
        defineFlagshipFlagStates(prRegistries, {
          existingOnMain: { default_variation: "on" },
          missingOnMain: { default_variation: "on" },
          brandNewFlag: { default_variation: "on" },
        }),
      ),
    ),
  );

  function previewSync(fake: ReturnType<typeof createFakeFlagship>) {
    return runFlagshipSync({
      client: createFlagshipApiClient({
        accountId: ACCOUNT_ID,
        appId: APP_ID,
        apiToken: API_TOKEN,
        fetch: fake.fetch,
      }),
      desired: fromPr,
      options: CREATE_ONLY,
      dryRun: false,
      trustedForCreate,
    });
  }

  test("reports the PR's change to an existing flag as deferred, and creates main's missing flags with main's state", async () => {
    const existingOnMain = onMain.find((flag) => flag.key === "existingOnMain");

    if (!existingOnMain) throw new Error("existingOnMain is missing");

    const fake = createFakeFlagship([
      remoteFlag({
        key: "existingOnMain",
        description: existingOnMain.description,
        default_variation: existingOnMain.default_variation,
        variations: { ...existingOnMain.variations },
        metadata: { ...existingOnMain.metadata },
      }),
    ]);

    const result = await previewSync(fake);

    expect(result.applied).toBe(true);
    expect(result.plan.actions).toContainEqual({
      type: "deferred-update",
      key: "existingOnMain",
      changes: ["default_variation"],
    });
    expect(result.plan.actions.filter((action) => action.type === "unchanged")).toEqual([]);
    expect(fake.requests.some((request) => request.method === "PUT")).toBe(false);
    expect(fake.flags.get("existingOnMain")?.default_variation).toBe("off");
    // main declares missingOnMain off; the PR's "on" waits for the merge.
    expect(fake.flags.get("missingOnMain")?.default_variation).toBe("off");
    expect(fake.flags.get("brandNewFlag")?.default_variation).toBe("on");
    expect(formatFlagshipSyncSummary(result, false)).toContain(
      "~ existingOnMain: would update default_variation on merge to main (deferred)",
    );
  });

  test("leaves out flags only main declares", async () => {
    const fake = createFakeFlagship([]);

    await runFlagshipSync({
      client: createFlagshipApiClient({
        accountId: ACCOUNT_ID,
        appId: APP_ID,
        apiToken: API_TOKEN,
        fetch: fake.fetch,
      }),
      desired: [],
      options: CREATE_ONLY,
      dryRun: false,
      trustedForCreate,
    });

    expect(fake.flags.size).toBe(0);
  });
});

describe("draft preview flags", () => {
  const released = defineFeatureFlags({
    released: { type: "boolean", defaultValue: false, description: "Released." },
  });

  const mainBefore = { client: released, server: defineFeatureFlags({}) };

  const withNumberDraft = {
    client: released,
    server: defineFeatureFlags({
      draftLimit: { type: "number", defaultValue: 5, description: "Draft." },
    }),
  };

  const withObjectDraft = {
    client: released,
    server: defineFeatureFlags({
      draftLimit: {
        type: "object",
        schema: z.object({ perMinute: z.number() }),
        defaultValue: { perMinute: 5 },
        description: "Draft.",
      },
    }),
  };

  const desiredOf = (registries: FeatureFlagRegistries) =>
    buildDesiredFlagshipFlags(registries, defineFlagshipFlagStates(registries, {}));

  const releasedOnMain = desiredOf(mainBefore);
  const mainTrusted = new Map(releasedOnMain.map((flag) => [flag.key, flag]));
  const managed = { managedBy: "trizum-flagship-sync" } as const;

  function remoteReleased() {
    return remoteFlag({
      key: "released",
      description: "Released.",
      default_variation: "off",
      variations: { off: false, on: true },
      metadata: { ...managed, scope: "client" },
    });
  }

  /** The number draft an earlier preview of the PR created. */
  function numberDraft(overrides: Partial<RemoteFlagshipFlag> = {}) {
    return remoteFlag({
      key: "draftLimit",
      description: "Draft.",
      default_variation: "default",
      variations: { default: 5 },
      metadata: { ...managed, scope: "server", preview: true },
      ...overrides,
    });
  }

  function run(
    fake: ReturnType<typeof createFakeFlagship>,
    desired: ReturnType<typeof desiredOf>,
    options: FlagshipSyncOptions,
    {
      trustedForCreate,
      dryRun = false,
    }: { trustedForCreate?: typeof mainTrusted; dryRun?: boolean } = {},
  ) {
    return runFlagshipSync({
      client: createFlagshipApiClient({
        accountId: ACCOUNT_ID,
        appId: APP_ID,
        apiToken: API_TOKEN,
        fetch: fake.fetch,
      }),
      desired,
      options,
      dryRun,
      trustedForCreate,
    });
  }

  const preview = (
    fake: ReturnType<typeof createFakeFlagship>,
    registries: FeatureFlagRegistries,
  ) => run(fake, desiredOf(registries), CREATE_ONLY, { trustedForCreate: mainTrusted });

  test("a preview marks the flags it creates for keys main doesn't declare as drafts", async () => {
    const fake = createFakeFlagship([]);

    await preview(fake, withNumberDraft);

    expect(fake.flags.get("draftLimit")?.metadata).toEqual({
      ...managed,
      scope: "server",
      preview: true,
    });
    expect(fake.flags.get("released")?.metadata).toEqual({ ...managed, scope: "client" });

    // Another run of the same preview leaves the draft alone.
    const again = await preview(fake, withNumberDraft);

    expect(again.plan.actions).toContainEqual({ type: "unchanged", key: "draftLimit" });
    expect(fake.flags.get("draftLimit")?.metadata?.preview).toBe(true);
  });

  test("a preview recreates its draft when the PR changes the draft's type", async () => {
    const fake = createFakeFlagship([remoteReleased(), numberDraft()]);

    const dryRun = await run(fake, desiredOf(withObjectDraft), CREATE_ONLY, {
      trustedForCreate: mainTrusted,
      dryRun: true,
    });

    expect(formatFlagshipSyncSummary(dryRun, true)).toContain(
      "± draftLimit: would recreate draft preview flag (was number)",
    );
    expect(fake.requests.map(({ method }) => method)).toEqual(["GET"]);

    const result = await preview(fake, withObjectDraft);

    expect(result.plan.conflicts).toEqual([]);
    expect(result.plan.actions).toContainEqual(
      expect.objectContaining({ type: "recreate", key: "draftLimit", previousType: "number" }),
    );
    expect(fake.requests.slice(1).map(({ method }) => method)).toEqual([
      "GET",
      "GET",
      "DELETE",
      "POST",
    ]);
    expect(fake.flags.get("draftLimit")).toMatchObject({
      variations: { default: { perMinute: 5 } },
      metadata: { ...managed, scope: "server", preview: true },
    });
    expect(formatFlagshipSyncSummary(result, false)).toContain(
      "± draftLimit: recreated draft preview flag (was number)",
    );
  });

  test("main promotes a draft of the right type, keeping other metadata", async () => {
    const fake = createFakeFlagship([
      remoteReleased(),
      numberDraft({ metadata: { ...managed, scope: "server", preview: true, note: "Ask Ana." } }),
    ]);

    const result = await run(fake, desiredOf(withNumberDraft), NORMAL);

    expect(result.plan.actions).toContainEqual({
      type: "update",
      key: "draftLimit",
      flag: expect.anything(),
      changes: ["metadata"],
    });
    expect(fake.flags.get("draftLimit")?.metadata).toEqual({
      ...managed,
      scope: "server",
      note: "Ask Ana.",
    });

    const again = await run(fake, desiredOf(withNumberDraft), NORMAL);

    expect(again.plan.actions.every(({ type }) => type === "unchanged")).toBe(true);
  });

  test("main recreates a draft of another type without blocking other flags", async () => {
    const fake = createFakeFlagship([
      remoteReleased(),
      numberDraft(),
      remoteFlag({ key: "orphan", metadata: { ...managed, scope: "client" } }),
    ]);

    const desired = buildDesiredFlagshipFlags(
      withObjectDraft,
      defineFlagshipFlagStates(withObjectDraft, { released: { default_variation: "on" } }),
    );

    const result = await run(fake, desired, NORMAL);

    expect(result.plan.conflicts).toEqual([]);
    expect(fake.flags.get("released")?.default_variation).toBe("on");
    expect(fake.flags.get("draftLimit")).toMatchObject({
      variations: { default: { perMinute: 5 } },
      metadata: { ...managed, scope: "server" },
    });
    expect(fake.flags.get("draftLimit")?.metadata).not.toHaveProperty("preview");
    expect(formatFlagshipSyncSummary(result, false)).toContain(
      "± draftLimit: recreated draft preview flag (was number), promoted",
    );
  });

  test("a production deploy promotes a draft without rolling back main's state", async () => {
    // main has changed the draft since the release being deployed declared it.
    const onMain = numberDraft({
      enabled: false,
      variations: { default: 5, large: 50 },
      default_variation: "large",
      rules: [
        {
          priority: 1,
          conditions: [{ attribute: "platform", operator: "equals", value: "ios" }],
          serve_variation: "default",
        },
      ],
      metadata: { ...managed, scope: "server", preview: true, note: "Ask Ana." },
    });

    const fake = createFakeFlagship([remoteReleased(), onMain]);

    const result = await run(fake, desiredOf(withNumberDraft), CREATE_ONLY);

    expect(result.plan.actions).toContainEqual({
      type: "promote",
      key: "draftLimit",
      metadata: { ...managed, scope: "server", note: "Ask Ana." },
    });
    expect(fake.flags.get("draftLimit")).toEqual({
      ...onMain,
      metadata: { ...managed, scope: "server", note: "Ask Ana." },
    });
    expect(fake.flags.get("released")).toEqual(remoteReleased());
    expect(formatFlagshipSyncSummary(result, false)).toContain(
      "~ draftLimit: promoted draft preview flag (metadata only)",
    );

    // Only the metadata is sent, never a full replace.
    const writes = fake.requests.filter(({ method }) => method !== "GET");

    expect(writes).toEqual([
      expect.objectContaining({ method: "PATCH", url: `${FLAGS_URL}/draftLimit` }),
    ]);
    expect(writes[0]?.patch).toEqual({
      metadata: { ...managed, scope: "server", note: "Ask Ana." },
    });
  });

  test("a production promotion never overwrites a rule or variation main adds right before it", async () => {
    const rule = {
      priority: 1,
      conditions: [{ attribute: "platform", operator: "equals", value: "ios" }],
      serve_variation: "large",
    };

    let added = false;
    const fake = createFakeFlagship([remoteReleased(), numberDraft()]);

    // main's sync adds a rule and a variation after the promotion's re-read,
    // right before its write.
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);

      if (request.method === "PATCH" && !added) {
        added = true;
        const current = fake.flags.get("draftLimit");

        if (current) {
          fake.flags.set("draftLimit", {
            ...current,
            variations: { ...current.variations, large: 50 },
            rules: [rule],
          });
        }
      }

      return fake.fetch(request);
    };

    await run({ ...fake, fetch }, desiredOf(withNumberDraft), CREATE_ONLY);

    expect(added).toBe(true);
    expect(fake.requests.some(({ method }) => method === "PUT")).toBe(false);
    expect(fake.requests.find(({ method }) => method === "PATCH")?.patch).toEqual({
      metadata: { ...managed, scope: "server" },
    });
    expect(fake.flags.get("draftLimit")).toEqual(
      numberDraft({
        variations: { default: 5, large: 50 },
        rules: [rule],
        metadata: { ...managed, scope: "server" },
      }),
    );
  });

  test("a production promotion creates a draft deleted before it, and re-plans one promoted since", async () => {
    const gone = createFakeFlagship([remoteReleased(), numberDraft()], {
      afterList: (flags) => {
        flags.delete("draftLimit");
      },
    });

    const created = await run(gone, desiredOf(withNumberDraft), CREATE_ONLY);

    expect(created.plan.actions).toContainEqual(
      expect.objectContaining({ type: "create", key: "draftLimit" }),
    );
    expect(gone.flags.get("draftLimit")?.metadata).toEqual({ ...managed, scope: "server" });

    const promoted = createFakeFlagship([remoteReleased(), numberDraft()], {
      afterList: (flags) => {
        flags.set(
          "draftLimit",
          numberDraft({ enabled: false, metadata: { ...managed, scope: "server" } }),
        );
      },
    });

    const result = await run(promoted, desiredOf(withNumberDraft), CREATE_ONLY);

    expect(result.plan.actions).toContainEqual({
      type: "deferred-update",
      key: "draftLimit",
      changes: ["enabled"],
    });
    expect(promoted.requests.some(({ method }) => method !== "GET")).toBe(false);
  });

  test("a production deploy re-reads a draft before promoting it", async () => {
    const fake = createFakeFlagship([remoteReleased(), numberDraft()], {
      afterList: (flags) => {
        flags.set("draftLimit", numberDraft({ enabled: false }));
      },
    });

    await run(fake, desiredOf(withNumberDraft), CREATE_ONLY);

    expect(fake.flags.get("draftLimit")).toEqual(
      numberDraft({ enabled: false, metadata: { ...managed, scope: "server" } }),
    );
  });

  test("a production deploy recreates a draft of another type as a released flag", async () => {
    const fake = createFakeFlagship([remoteReleased(), numberDraft()]);

    const result = await run(fake, desiredOf(withObjectDraft), CREATE_ONLY);

    expect(result.plan.conflicts).toEqual([]);
    expect(fake.flags.get("draftLimit")).toMatchObject({
      variations: { default: { perMinute: 5 } },
      metadata: { ...managed, scope: "server" },
    });
    expect(fake.flags.get("draftLimit")?.metadata).not.toHaveProperty("preview");
  });

  test("never deletes a draft promoted between the listing and its recreate", async () => {
    const fake = createFakeFlagship([remoteReleased(), numberDraft()], {
      afterList: (flags) => {
        flags.set("draftLimit", numberDraft({ metadata: { ...managed, scope: "server" } }));
      },
    });

    const result = await run(fake, desiredOf(withObjectDraft), NORMAL);

    expect(result.plan.conflicts).toEqual([
      { type: "type-mismatch", key: "draftLimit", expected: "object", actual: "number" },
    ]);
    expect(fake.requests.some(({ method }) => method === "DELETE")).toBe(false);
    expect(fake.flags.get("draftLimit")?.variations).toEqual({ default: 5 });
  });

  /** The object draft another PR's preview creates for the same key. */
  function objectDraft() {
    return remoteFlag({
      key: "draftLimit",
      description: "Draft.",
      default_variation: "default",
      variations: { default: { perMinute: 5 } },
      metadata: { ...managed, scope: "server", preview: true },
    });
  }

  test("main recreates a draft of another type created between its listing and its create", async () => {
    const fake = createFakeFlagship([remoteReleased()], {
      afterList: (flags) => {
        flags.set("draftLimit", objectDraft());
      },
    });

    const result = await run(fake, desiredOf(withNumberDraft), NORMAL);

    expect(result.plan.conflicts).toEqual([]);
    expect(result.plan.actions).toContainEqual(
      expect.objectContaining({ type: "recreate", key: "draftLimit", previousType: "object" }),
    );
    expect(
      fake.requests
        .filter(({ method, url }) => method !== "GET" || url === `${FLAGS_URL}/draftLimit`)
        .map(({ method }) => method),
    ).toEqual(["POST", "GET", "DELETE", "POST"]);
    expect(fake.flags.get("draftLimit")).toMatchObject({
      variations: { default: 5 },
      metadata: { ...managed, scope: "server" },
    });
    expect(fake.flags.get("draftLimit")?.metadata).not.toHaveProperty("preview");
  });

  test("main reports a conflict when a draft of another type reappears after recreating one it raced", async () => {
    let deletes = 0;

    const fake = createFakeFlagship([remoteReleased()], {
      afterList: (flags) => {
        flags.set("draftLimit", objectDraft());
      },
    });

    const fetch: typeof globalThis.fetch = async (input, init) => {
      const response = await fake.fetch(input, init);

      if (new Request(input, init).method === "DELETE") {
        deletes++;
        fake.flags.set("draftLimit", objectDraft());
      }

      return response;
    };

    const result = await run({ ...fake, fetch }, desiredOf(withNumberDraft), NORMAL);

    expect(result.plan.conflicts).toEqual([
      { type: "type-mismatch", key: "draftLimit", expected: "number", actual: "object" },
    ]);
    expect(deletes).toBe(1);
    expect(fake.flags.get("draftLimit")?.variations).toEqual({ default: { perMinute: 5 } });
  });

  test("a draft of another type that reappears after its recreate is a conflict", async () => {
    let deletes = 0;
    const fake = createFakeFlagship([remoteReleased(), numberDraft()]);

    const fetch: typeof globalThis.fetch = async (input, init) => {
      const response = await fake.fetch(input, init);

      // Another preview creates the number draft again right after the delete.
      if (new Request(input, init).method === "DELETE" && deletes++ === 0) {
        fake.flags.set("draftLimit", numberDraft());
      }

      return response;
    };

    const result = await run({ ...fake, fetch }, desiredOf(withObjectDraft), NORMAL);

    expect(result.plan.conflicts).toEqual([
      { type: "type-mismatch", key: "draftLimit", expected: "object", actual: "number" },
    ]);
    expect(deletes).toBe(1);
  });

  test("keeps the type-mismatch guard for released, dashboard, and main-declared flags", () => {
    const desired = desiredOf(withObjectDraft);

    const conflict = {
      type: "type-mismatch",
      key: "draftLimit",
      expected: "object",
      actual: "number",
    };

    // Promoted: main or a production deploy released it.
    expect(
      planFlagshipSync(
        desired,
        [numberDraft({ metadata: { ...managed, scope: "server" } })],
        NORMAL,
      ).conflicts,
    ).toEqual([conflict]);

    // Created in the dashboard, even with a preview marker.
    expect(
      planFlagshipSync(
        desired,
        [numberDraft({ metadata: { scope: "server", preview: true } })],
        NORMAL,
      ).conflicts,
    ).toEqual([conflict]);

    // A preview never replaces a key main declares, even a draft.
    const mainDeclares = new Map(desiredOf(withNumberDraft).map((flag) => [flag.key, flag]));

    expect(planFlagshipSync(desired, [numberDraft()], CREATE_ONLY, mainDeclares).conflicts).toEqual(
      [conflict],
    );
  });
});

describe("createFlagshipApiClient", () => {
  function createClient(fetch: typeof globalThis.fetch) {
    return createFlagshipApiClient({
      accountId: ACCOUNT_ID,
      appId: APP_ID,
      apiToken: API_TOKEN,
      fetch,
    });
  }

  test("follows cursors across pages", async () => {
    const fake = createFakeFlagship(syncedRemote(), { pageSize: 2 });

    const flags = await createClient(fake.fetch).listFlags();

    expect(flags.map((flag) => flag.key)).toEqual(defaultDesired.map((flag) => flag.key));
    expect(fake.requests.map((request) => new URL(request.url).searchParams.get("cursor"))).toEqual(
      [null, "2", "4"],
    );
  });

  test("stops when the API repeats a cursor", async () => {
    const fetch: typeof globalThis.fetch = async () =>
      Response.json({ success: true, result: [], result_info: { cursor: "same" } });

    await expect(createClient(fetch).listFlags()).rejects.toThrow(
      "returned a cursor it already returned",
    );
  });

  test("reports Cloudflare errors without the API token", async () => {
    const fetch: typeof globalThis.fetch = async () =>
      Response.json(
        {
          success: false,
          errors: [{ code: 10000, message: `Authentication error for ${API_TOKEN}` }],
          result: null,
        },
        { status: 403 },
      );

    const create = () =>
      createClient(fetch).createFlag({
        key: "newBalances",
        description: "",
        enabled: true,
        default_variation: "off",
        variations: { off: false },
        rules: [],
        metadata: {},
      });

    await expect(create()).rejects.toThrow(
      `POST /accounts/${ACCOUNT_ID}/flagship/apps/${APP_ID}/flags failed with 403: 10000`,
    );
    await expect(create()).rejects.not.toThrow(API_TOKEN);
  });

  test("reports network failures and non-JSON responses without the API token", async () => {
    const failing = createClient(async () => {
      throw new TypeError(`connect failed with Bearer ${API_TOKEN}`);
    });

    const html = createClient(
      async () => new Response("<html>Bad gateway</html>", { status: 502 }),
    );

    await expect(failing.deleteFlag("x")).rejects.toThrow("DELETE");
    await expect(failing.deleteFlag("x")).rejects.not.toThrow(API_TOKEN);
    await expect(html.listFlags()).rejects.toThrow("returned 502 without a JSON body");
  });

  test("reads one flag, and undefined for a missing one", async () => {
    const fake = createFakeFlagship(syncedRemote());
    const flagship = createClient(fake.fetch);

    await expect(flagship.getFlag("theme")).resolves.toMatchObject({ key: "theme" });
    await expect(flagship.getFlag("missing")).resolves.toBeUndefined();
    expect(fake.requests.map((request) => request.url)).toEqual([
      `${FLAGS_URL}/theme`,
      `${FLAGS_URL}/missing`,
    ]);
  });

  test("never reports the API token from a malformed response", async () => {
    const malformed = {
      key: "x",
      enabled: true,
      default_variation: "on",
      variations: { on: true },
      metadata: { [API_TOKEN]: { nested: true } },
    };

    const list = createClient(async () => Response.json({ success: true, result: [malformed] }));
    const get = createClient(async () => Response.json({ success: true, result: malformed }));

    for (const read of [() => list.listFlags(), () => get.getFlag("x")]) {
      const error = await read().then(
        () => undefined,
        (caught: Error) => caught,
      );

      if (!error) throw new Error("Expected the read to fail");

      expect(error).toBeInstanceOf(Error);
      expect(String(error)).toContain("unexpected shape");
      expect(String(error)).toContain("[redacted]");
      expect(String(error)).not.toContain(API_TOKEN);
      expect(formatFlagshipSyncError(error, API_TOKEN)).not.toContain(API_TOKEN);
    }
  });

  test.each(["__proto__", "constructor", "prototype"])(
    "rejects a remote flag with a variation or metadata key named %s",
    async (name) => {
      for (const field of ["variations", "metadata"] as const) {
        const flag: unknown = JSON.parse(
          `{"key":"x","enabled":true,"default_variation":"on","variations":{"on":true},"${field}":{"${name}":true}}`,
        );

        const fetch: typeof globalThis.fetch = async () =>
          new Response(JSON.stringify({ success: true, result: [flag] }));

        await expect(createClient(fetch).listFlags()).rejects.toThrow("unexpected shape");
      }
    },
  );

  test("rejects a remote flag with a __proto__ key nested in an object variation", async () => {
    const flag: unknown = JSON.parse(
      '{"key":"x","enabled":true,"default_variation":"default","variations":{"default":{"limits":{"__proto__":{"admin":true}}}}}',
    );

    const fetch: typeof globalThis.fetch = async () =>
      new Response(JSON.stringify({ success: true, result: [flag] }));

    await expect(createClient(fetch).listFlags()).rejects.toThrow("unexpected shape");
  });

  test.each(["__proto__", "constructor"])(
    "rejects a remote flag with a %s key nested in a rule condition",
    async (name) => {
      const flag: unknown = JSON.parse(
        `{"key":"x","enabled":true,"default_variation":"on","variations":{"on":true},"rules":[{"priority":1,"serve_variation":"on","conditions":[{"attribute":"plan","operator":"equals","value":{"${name}":{"admin":true}}}]}]}`,
      );

      const fetch: typeof globalThis.fetch = async () =>
        new Response(JSON.stringify({ success: true, result: [flag] }));

      await expect(createClient(fetch).listFlags()).rejects.toThrow("unexpected shape");
    },
  );

  test("rejects flags in an unexpected shape", async () => {
    const fetch: typeof globalThis.fetch = async () =>
      Response.json({ success: true, result: [{ key: "x", enabled: "yes" }] });

    await expect(createClient(fetch).listFlags()).rejects.toThrow("unexpected shape");
  });
});

describe("readFlagshipTarget", () => {
  const wranglerConfig = new URL("../wrangler.jsonc", import.meta.url);

  test("reads the account and the FLAGS app from wrangler.jsonc", async () => {
    await expect(readFlagshipTarget(fileURLToPath(wranglerConfig), {})).resolves.toEqual({
      accountId: "0386b05d89cdce85a2ff1f9439795ac2",
      appId: "c97c000e-bdbe-43d8-a6a0-279aff17c780",
    });
  });

  test("lets the environment override both", async () => {
    await expect(
      readFlagshipTarget(wranglerConfig, {
        CLOUDFLARE_ACCOUNT_ID: "other-account",
        FLAGSHIP_APP_ID: "other-app",
      }),
    ).resolves.toEqual({ accountId: "other-account", appId: "other-app" });
  });
});

describe("parseJsonc", () => {
  test("strips comments and trailing commas outside strings", () => {
    expect(
      parseJsonc(
        `{
        // line comment
        "url": "https://example.com/*not-a-comment*/", /* block */
        "list": [1, 2,],
        "text": "a, }",
      }`,
        z.json(),
      ),
    ).toEqual({ url: "https://example.com/*not-a-comment*/", list: [1, 2], text: "a, }" });
  });

  test("ends a line comment at a carriage return", () => {
    expect(parseJsonc('{\r  // comment\r  "a": 1\r}', z.json())).toEqual({ a: 1 });
  });

  test.each(["[1/*gap*/2]", "[,]", '{"a": 1,,}', '{"a": }', "{"])("rejects %s", (text) => {
    expect(() => parseJsonc(text, z.json())).toThrow("Invalid JSONC");
  });
});

describe("parseFlagshipSyncArgs", () => {
  test("parses the supported flags", () => {
    expect(parseFlagshipSyncArgs(["--dry-run", "--create-only"])).toEqual({
      help: false,
      dryRun: true,
      createOnly: true,
      prune: false,
      exportDesired: undefined,
      desiredJson: undefined,
    });
    expect(parseFlagshipSyncArgs(["--", "--prune"]).prune).toBe(true);
    expect(parseFlagshipSyncArgs(["--export-desired", "/tmp/flags.json"]).exportDesired).toBe(
      "/tmp/flags.json",
    );
    expect(
      parseFlagshipSyncArgs(["--", "--create-only", "--desired-json", "/tmp/flags.json"]),
    ).toMatchObject({ createOnly: true, desiredJson: "/tmp/flags.json" });
  });

  test("rejects unknown flags and invalid combinations", () => {
    expect(() => parseFlagshipSyncArgs(["--force"])).toThrow('Unknown argument "--force"');
    expect(() => parseFlagshipSyncArgs(["--create-only", "--prune"])).toThrow("can't be combined");
    expect(() => parseFlagshipSyncArgs(["--desired-json"])).toThrow("--desired-json needs a path");
    expect(() => parseFlagshipSyncArgs(["--export-desired", "--prune"])).toThrow(
      "--export-desired needs a path",
    );
    expect(() => parseFlagshipSyncArgs(["--export-desired", "a.json", "--create-only"])).toThrow(
      "can't be combined with other options",
    );
    expect(() =>
      parseFlagshipSyncArgs(["--export-desired", "a.json", "--desired-json", "b.json"]),
    ).toThrow("can't be combined with other options");
  });
});

describe("formatFlagshipSyncError", () => {
  test("removes the API token from any error the CLI prints", () => {
    expect(formatFlagshipSyncError(new Error(`bad key "${API_TOKEN}"`), ` ${API_TOKEN}\n`)).toBe(
      'bad key "[redacted]"',
    );
    expect(formatFlagshipSyncError(new Error("plain"), undefined)).toBe("plain");
  });
});

describe("desired flags as JSON", () => {
  const desired = buildDesiredFlagshipFlags(
    registries,
    defineFlagshipFlagStates(registries, {
      newBalances: {
        rules: [
          {
            conditions: [{ attribute: "platform", operator: "in", value: ["ios"] }],
            serve_variation: "on",
            rollout: { percentage: 25, attribute: "userId" },
          },
        ],
      },
    }),
  );

  type Edit = (file: { version: number; flags: Record<string, FeatureFlagJson>[] }) => void;

  function tampered(edit: Edit) {
    // SAFETY: The serialized file is an object with a version and a list of flag objects.
    const file = JSON.parse(serializeDesiredFlagshipFlags(desired)) as Parameters<Edit>[0];

    edit(file);

    return JSON.stringify(file);
  }

  test("round-trips through --export-desired and --desired-json", async () => {
    const parsed = parseDesiredFlagshipFlags(serializeDesiredFlagshipFlags(desired));

    expect(parsed).toEqual(desired);

    // Syncing the parsed flags creates exactly what the registries would.
    const fromJson = createFakeFlagship([]);
    const fromCode = createFakeFlagship([]);

    await sync(fromJson, CREATE_ONLY, { desired: parsed });
    await sync(fromCode, CREATE_ONLY, { desired });

    expect([...fromJson.flags.values()]).toEqual([...fromCode.flags.values()]);
  });

  test.each<[string, string, string]>([
    ["malformed JSON", "{ not json", "not valid JSON"],
    ["an unknown version", JSON.stringify({ version: 2, flags: [] }), "not valid"],
    [
      "a target field",
      tampered((file) => Object.assign(file, { app_id: "other-app" })),
      "not valid",
    ],
    [
      "an extra flag field",
      tampered((file) => Object.assign(file.flags[0], { account_id: "x" })),
      "not valid",
    ],
    [
      "a key Flagship can't store",
      tampered((file) => Object.assign(file.flags[0], { key: "new.balances" })),
      "not valid",
    ],
    [
      "a duplicate key",
      tampered((file) => file.flags.push(file.flags[0])),
      'Feature flag "newBalances" is defined more than once',
    ],
    [
      "a variation of the wrong type",
      tampered((file) => Object.assign(file.flags[0], { variations: { off: false, on: "yes" } })),
      'Variation "on" of flag "newBalances" is not a boolean value',
    ],
    [
      "a missing default variation",
      tampered((file) => Object.assign(file.flags[0], { default_variation: "maybe" })),
      'Default variation "maybe" of flag "newBalances" is not one of its variations',
    ],
    [
      "a rule serving a missing variation",
      tampered((file) =>
        Object.assign(file.flags[0], {
          rules: [{ priority: 1, conditions: [], serve_variation: "maybe" }],
        }),
      ),
      `Rule 1's serve_variation "maybe"`,
    ],
    [
      "a rule without a priority",
      tampered((file) =>
        Object.assign(file.flags[0], { rules: [{ conditions: [], serve_variation: "on" }] }),
      ),
      "not valid",
    ],
    [
      "an unknown operator",
      tampered((file) =>
        Object.assign(file.flags[0], {
          rules: [
            {
              priority: 1,
              conditions: [{ attribute: "a", operator: "matches", value: "x" }],
              serve_variation: "on",
            },
          ],
        }),
      ),
      "not valid",
    ],
    [
      "metadata claiming another owner",
      tampered((file) =>
        Object.assign(file.flags[0], { metadata: { managedBy: "someone-else", scope: "client" } }),
      ),
      "not valid",
    ],
    [
      "extra metadata",
      tampered((file) =>
        Object.assign(file.flags[0], {
          metadata: { managedBy: "trizum-flagship-sync", scope: "client", owner: "x" },
        }),
      ),
      "not valid",
    ],
    [
      "an oversized variation",
      tampered((file) =>
        Object.assign(file.flags[0], {
          type: "string",
          variations: { default: "x".repeat(10 * 1024) },
          default_variation: "default",
          rules: [],
        }),
      ),
      "larger than 10240 bytes",
    ],
    [
      "a variation name longer than 64 characters",
      tampered((file) =>
        Object.assign(file.flags[0], {
          variations: { off: false, ["a".repeat(65)]: true },
          rules: [],
        }),
      ),
      "Invalid key in record",
    ],
    [
      "a variation name with a dot",
      tampered((file) =>
        Object.assign(file.flags[0], { variations: { off: false, "v1.0": true }, rules: [] }),
      ),
      "Invalid key in record",
    ],
    [
      "a condition string longer than 256 characters",
      tampered((file) =>
        Object.assign(file.flags[0], {
          rules: [
            {
              priority: 1,
              conditions: [{ attribute: "locale", operator: "equals", value: "x".repeat(257) }],
              serve_variation: "on",
            },
          ],
        }),
      ),
      "at most 256 characters",
    ],
    [
      "an in condition with a string longer than 256 characters",
      tampered((file) =>
        Object.assign(file.flags[0], {
          rules: [
            {
              priority: 1,
              conditions: [{ attribute: "locale", operator: "in", value: ["es", "x".repeat(257)] }],
              serve_variation: "on",
            },
          ],
        }),
      ),
      "at most 256 characters",
    ],
    [
      "a nested __proto__ in an object variation",
      tampered((file) =>
        Object.assign(file.flags[0], {
          type: "object",
          variations: { default: { limits: { perMinute: 1 } } },
          default_variation: "default",
          rules: [],
        }),
      ).replace('"perMinute"', '"__proto__"'),
      "at any depth",
    ],
    [
      "a __proto__ variation",
      serializeDesiredFlagshipFlags(desired).replace('"off": false', '"__proto__": false'),
      "not valid",
    ],
  ])("rejects %s", (_name, text, message) => {
    expect(() => parseDesiredFlagshipFlags(text)).toThrow(message);
  });

  test.each(["__proto__", "constructor"])("rejects a %s key nested in a rule condition", (name) => {
    const text = tampered((file) =>
      Object.assign(file.flags[0], {
        rules: [
          {
            priority: 1,
            conditions: [
              { attribute: "plan", operator: "equals", value: { placeholder: { admin: true } } },
            ],
            serve_variation: "on",
          },
        ],
      }),
    ).replace('"placeholder"', JSON.stringify(name));

    expect(() => parseDesiredFlagshipFlags(text)).toThrow("at any depth");
  });
});
