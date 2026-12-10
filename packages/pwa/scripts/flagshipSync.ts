import { readFile } from "node:fs/promises";
import { parse as parseJsoncText, printParseErrorCode, type ParseError } from "jsonc-parser";
import { z } from "zod";
import {
  FLAGSHIP_MANAGED_BY,
  assertValidFlagshipMetadata,
  flagshipNameSchema,
  withoutReservedKeys,
  type DesiredFlagshipFlag,
  type FlagshipRule,
} from "../src/lib/featureFlags/flagshipConfig.ts";
import {
  isSameFeatureFlagValue,
  toCanonicalJson,
  type FeatureFlagJson,
  type FeatureFlagValueType,
} from "../src/lib/featureFlags/registry.ts";

export {
  buildDesiredFlagshipFlags,
  parseDesiredFlagshipFlags,
  serializeDesiredFlagshipFlags,
} from "../src/lib/featureFlags/flagshipConfig.ts";

/*
 * Applies the desired flag state to Cloudflare Flagship. It keeps no state of
 * its own: every run lists the remote flags, plans against them, and writes
 * only the difference. Planning is pure; `createFlagshipApiClient` is the only
 * part that talks to Cloudflare.
 */

type FlagshipMetadataValue = string | number | boolean;

type FlagshipMetadata = Readonly<Record<string, FlagshipMetadataValue>>;

const flagshipMetadataSchema = withoutReservedKeys(
  z.record(flagshipNameSchema, z.union([z.string(), z.number(), z.boolean()])),
);

/**
 * A flag as Flagship's API returns it. Rules stay opaque JSON here: a rule
 * written in the dashboard may use fields this sync doesn't model, and it is
 * compared, never interpreted.
 */
export const remoteFlagshipFlagSchema = z.looseObject({
  key: z.string(),
  description: z.string().nullish(),
  enabled: z.boolean(),
  default_variation: z.string(),
  variations: withoutReservedKeys(z.record(flagshipNameSchema, z.json())),
  rules: withoutReservedKeys(z.array(z.record(z.string(), z.json())))
    .nullish()
    .transform((rules) => rules ?? []),
  metadata: flagshipMetadataSchema.nullish(),
});

export type RemoteFlagshipFlag = z.infer<typeof remoteFlagshipFlagSchema>;

/** The body of a create (`POST`) or a full replace (`PUT`), as Wrangler's `toFlagInput` sends it. */
export interface FlagshipFlagInput {
  readonly key: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly default_variation: string;
  readonly variations: Readonly<Record<string, FeatureFlagJson>>;
  readonly rules: readonly FlagshipRule[];
  readonly metadata: FlagshipMetadata;
}

/**
 * The body of a partial update (`PATCH`). Only `metadata` is ever sent, so a
 * promotion never touches the state, variations, or rules another writer may
 * have changed since the flag was read.
 */
export interface FlagshipFlagPatch {
  readonly metadata: FlagshipMetadata;
}

/**
 * Metadata marking a draft: a flag a pull request preview created for a key
 * `main` doesn't declare yet. Nothing released reads a draft, so a later
 * preview or `main` may recreate it with another type. `main`'s sync, or a
 * production deploy, promotes it by dropping the marker; from then on a type
 * change is a conflict like any other.
 */
export const FLAGSHIP_PREVIEW_METADATA_KEY = "preview";

export interface FlagshipSyncOptions {
  /**
   * Create missing flags, recreate a draft whose type changed, and, outside a
   * preview, promote drafts with a metadata-only `PATCH`; report other changes
   * to existing flags as deferred.
   */
  readonly createOnly: boolean;
  /** Delete flags this sync created that are no longer in the registries. */
  readonly prune: boolean;
}

/** A field the sync owns, named as Flagship names it. */
export type FlagshipManagedField =
  | "description"
  | "enabled"
  | "default_variation"
  | "variations"
  | "rules"
  | "metadata";

export type FlagshipSyncAction =
  | { readonly type: "create"; readonly key: string; readonly flag: FlagshipFlagInput }
  | {
      readonly type: "update";
      readonly key: string;
      readonly flag: FlagshipFlagInput;
      readonly changes: readonly FlagshipManagedField[];
    }
  | {
      /**
       * Promotes a draft by dropping only its draft marker, with a
       * metadata-only `PATCH`, so the flag's state stays exactly as it is.
       */
      readonly type: "promote";
      readonly key: string;
      readonly metadata: FlagshipMetadata;
    }
  | {
      readonly type: "deferred-update";
      readonly key: string;
      readonly changes: readonly FlagshipManagedField[];
    }
  | {
      /** Deletes a draft whose type changed and creates it again with the new one. */
      readonly type: "recreate";
      readonly key: string;
      readonly previousType: string;
      readonly flag: FlagshipFlagInput;
    }
  | { readonly type: "unchanged"; readonly key: string }
  | { readonly type: "orphan"; readonly key: string; readonly managed: boolean }
  | { readonly type: "delete"; readonly key: string };

/** A remote flag whose variations can't hold the registry's type. Writing over it would break evaluation. */
export interface FlagshipTypeMismatch {
  readonly type: "type-mismatch";
  readonly key: string;
  readonly expected: FeatureFlagValueType;
  readonly actual: string;
}

export interface FlagshipSyncPlan {
  readonly actions: readonly FlagshipSyncAction[];
  readonly conflicts: readonly FlagshipTypeMismatch[];
}

/**
 * Trusted specs, by key, that a missing flag is created with instead of its
 * desired one. A pull request preview passes `main`'s flags: a key `main`
 * already declares is created with `main`'s state, so a preview never
 * publishes a state that hasn't merged, while the diff of an existing flag
 * still reports what the PR proposes.
 */
export type FlagshipTrustedFlags = ReadonlyMap<string, DesiredFlagshipFlag>;

/**
 * Compares the desired flags with the remote ones. Missing flags are always
 * created, with their `trustedForCreate` spec when it has one; changed ones are
 * updated, or deferred with `createOnly`; remote flags not in code are deleted
 * with `prune` when this sync manages them, and reported as orphans otherwise.
 *
 * A preview (`trustedForCreate` given) marks the flags it creates for keys
 * `main` doesn't declare as drafts. A draft whose type changed is recreated
 * rather than reported as a mismatch, unless `main` declares its key; outside
 * a preview, a draft of the right type is promoted. Under `createOnly` that
 * promotion keeps the flag's remote state and only drops the marker, so an
 * older release never rolls back `main`'s.
 */
export function planFlagshipSync(
  desired: readonly DesiredFlagshipFlag[],
  remote: readonly RemoteFlagshipFlag[],
  options: FlagshipSyncOptions,
  trustedForCreate?: FlagshipTrustedFlags,
): FlagshipSyncPlan {
  assertCompatibleOptions(options);

  const seen = new Set<string>();

  for (const flag of desired) {
    if (seen.has(flag.key)) throw new Error(`Feature flag "${flag.key}" is defined more than once`);

    seen.add(flag.key);
  }

  const remoteByKey = new Map(remote.map((flag) => [flag.key, flag]));
  const actions: FlagshipSyncAction[] = [];
  const conflicts: FlagshipTypeMismatch[] = [];

  for (const flag of desired) {
    const planned = planFlag(flag, remoteByKey.get(flag.key), options, trustedForCreate);

    if (planned.type === "type-mismatch") {
      conflicts.push(planned);
    } else {
      actions.push(planned);
    }
  }

  for (const flag of remote) {
    if (seen.has(flag.key)) continue;

    actions.push(planOrphan(flag, options));
  }

  return { actions, conflicts };
}

/**
 * The action for one desired flag against its remote state, or the type
 * mismatch that blocks it. Runs again on a fresh read right before each write.
 */
function planFlag(
  flag: DesiredFlagshipFlag,
  existing: RemoteFlagshipFlag | undefined,
  options: FlagshipSyncOptions,
  trustedForCreate: FlagshipTrustedFlags | undefined,
): FlagshipSyncAction | FlagshipTypeMismatch {
  const isPreview = trustedForCreate !== undefined;

  if (!existing) {
    const trusted = trustedForCreate?.get(flag.key);
    const draft = isPreview && trusted === undefined;

    return { type: "create", key: flag.key, flag: toFlagInput(trusted ?? flag, undefined, draft) };
  }

  const actual = inferVariationType(existing.variations);
  const draft = isDraftFlag(existing);

  if (actual !== flag.type) {
    // A key main declares may be released, so its type is never replaced.
    if (draft && !trustedForCreate?.has(flag.key)) {
      return {
        type: "recreate",
        key: flag.key,
        previousType: actual,
        flag: toFlagInput(flag, existing, isPreview),
      };
    }

    return { type: "type-mismatch", key: flag.key, expected: flag.type, actual };
  }

  const promote = draft && !isPreview;

  if (options.createOnly && promote) {
    return { type: "promote", key: flag.key, metadata: toPromotedMetadata(existing) };
  }

  const changes = diffManagedFields(flag, existing);

  if (promote && !changes.includes("metadata")) changes.push("metadata");

  if (changes.length === 0) return { type: "unchanged", key: flag.key };

  if (options.createOnly) return { type: "deferred-update", key: flag.key, changes };

  return { type: "update", key: flag.key, flag: toFlagInput(flag, existing, false), changes };
}

function isManagedFlag(flag: RemoteFlagshipFlag) {
  return flag.metadata?.managedBy === FLAGSHIP_MANAGED_BY;
}

/** A flag a preview created for a key `main` didn't declare, not promoted since. */
function isDraftFlag(flag: RemoteFlagshipFlag) {
  return isManagedFlag(flag) && flag.metadata?.[FLAGSHIP_PREVIEW_METADATA_KEY] === true;
}

/** A remote flag not in code: deleted with `prune` when this sync created it. */
function planOrphan(flag: RemoteFlagshipFlag, options: FlagshipSyncOptions): FlagshipSyncAction {
  const managed = isManagedFlag(flag);

  return options.prune && managed
    ? { type: "delete", key: flag.key }
    : { type: "orphan", key: flag.key, managed };
}

export function assertCompatibleOptions(options: FlagshipSyncOptions) {
  if (options.createOnly && options.prune) {
    throw new Error(
      "--create-only and --prune can't be combined: --create-only never prunes orphan flags",
    );
  }
}

/** Schemas naming each JSON value type, by the name a registry or a message uses. */
const variationTypeSchemas = {
  boolean: z.boolean(),
  number: z.number(),
  string: z.string(),
  object: z.record(z.string(), z.json()),
  array: z.array(z.json()),
  null: z.null(),
} as const;

/**
 * The value type every variation shares, named like a registry type, or a
 * description of why there isn't one.
 */
function inferVariationType(variations: Readonly<Record<string, FeatureFlagJson>>): string {
  const types = new Set(Object.values(variations).map(describeValueType));

  if (types.size === 0) return "no variations";

  if (types.size > 1) return `mixed (${[...types].toSorted().join(", ")})`;

  const [type] = types;

  return type;
}

function describeValueType(value: FeatureFlagJson): string {
  const match = Object.entries(variationTypeSchemas).find(
    ([, schema]) => schema.safeParse(value).success,
  );

  return match?.[0] ?? "unknown";
}

/**
 * The metadata the sync writes. `managedBy`, which lets `--prune` delete a
 * flag, is set only on flags the sync creates: a flag first created in the
 * dashboard keeps whatever owner it had, so pruning never deletes it.
 */
function managedMetadata(
  flag: DesiredFlagshipFlag,
  existing: RemoteFlagshipFlag | undefined,
): FlagshipMetadata {
  return existing ? { scope: flag.metadata.scope } : flag.metadata;
}

/**
 * The full body for a create or replace, marked as a draft when `draft`.
 * Remote metadata keys the sync doesn't own are kept, so a `PUT` or a
 * recreate never drops a note added in the dashboard. Only a draft's own
 * marker is dropped: a `preview` key on a flag that isn't a draft, such as a
 * dashboard note, is kept like any other. Throws when the merged metadata
 * breaks Flagship's limits.
 */
function toFlagInput(
  flag: DesiredFlagshipFlag,
  existing: RemoteFlagshipFlag | undefined,
  draft: boolean,
): FlagshipFlagInput {
  const existingDraft = existing !== undefined && isDraftFlag(existing);
  // A recreated flag is created again, so it takes all of the managed metadata.
  const managed = existingDraft ? flag.metadata : managedMetadata(flag, existing);
  const kept = existingDraft ? withoutDraftMarker(existing.metadata) : existing?.metadata;

  const metadata = Object.fromEntries([
    ...Object.entries({ ...kept, ...managed }),
    ...(draft ? [[FLAGSHIP_PREVIEW_METADATA_KEY, true] as const] : []),
  ]);

  assertValidFlagshipMetadata(flag.key, metadata);

  return {
    key: flag.key,
    description: flag.description,
    enabled: flag.enabled,
    default_variation: flag.default_variation,
    variations: flag.variations,
    rules: flag.rules,
    metadata,
  };
}

/** A draft's metadata, promoted: only the draft marker is dropped. */
function toPromotedMetadata(existing: RemoteFlagshipFlag): FlagshipMetadata {
  const metadata = withoutDraftMarker(existing.metadata);

  assertValidFlagshipMetadata(existing.key, metadata);

  return metadata;
}

function withoutDraftMarker(metadata: FlagshipMetadata | null | undefined): FlagshipMetadata {
  return Object.fromEntries(
    Object.entries(metadata ?? {}).filter(([name]) => name !== FLAGSHIP_PREVIEW_METADATA_KEY),
  );
}

function diffManagedFields(
  flag: DesiredFlagshipFlag,
  existing: RemoteFlagshipFlag,
): FlagshipManagedField[] {
  const changes: FlagshipManagedField[] = [];

  if (flag.description !== (existing.description ?? "")) changes.push("description");

  if (flag.enabled !== existing.enabled) changes.push("enabled");

  if (flag.default_variation !== existing.default_variation) changes.push("default_variation");

  if (!isSameFeatureFlagValue(flag.variations, existing.variations)) changes.push("variations");

  if (!areSameRules(flag.rules, existing.rules)) changes.push("rules");

  const managedMetadataDiffers = Object.entries(managedMetadata(flag, existing)).some(
    ([name, value]) => existing.metadata?.[name] !== value,
  );

  if (managedMetadataDiffers) changes.push("metadata");

  return changes;
}

/** Flagship buckets a rollout on this attribute when it names none. */
const DEFAULT_ROLLOUT_ATTRIBUTE = "targetingKey";

/**
 * A condition in a canonical form: the clauses of `AND` and `OR`, which match
 * the same in any order, sorted.
 */
function normalizeCondition(condition: FeatureFlagJson): FeatureFlagJson {
  const logical = logicalConditionSchema.safeParse(condition);

  if (!logical.success) return condition;

  return { ...logical.data, clauses: normalizeConditions(logical.data.clauses) };
}

/** An object with a list of clauses, as `AND` and `OR` conditions have. */
const logicalConditionSchema = z.object({ clauses: z.array(z.json()) }).catchall(z.json());

/** An object rollout, with or without a bucketing attribute. */
const rolloutWithAttributeSchema = z.object({ attribute: z.json().optional() }).catchall(z.json());

function normalizeConditions(conditions: readonly FeatureFlagJson[]): FeatureFlagJson[] {
  return conditions
    .map(normalizeCondition)
    .map((condition) => ({ condition, text: toCanonicalJson(condition) }))
    .toSorted((left, right) => (left.text < right.text ? -1 : left.text > right.text ? 1 : 0))
    .map(({ condition }) => condition);
}

/** A rollout without the default bucketing attribute, which is the same as naming none. */
function normalizeRollout(rollout: FeatureFlagJson): FeatureFlagJson {
  const parsed = rolloutWithAttributeSchema.safeParse(rollout);

  if (!parsed.success) return rollout;

  const { attribute, ...rest } = parsed.data;

  return attribute === DEFAULT_ROLLOUT_ATTRIBUTE || attribute === undefined
    ? rest
    : { ...rest, attribute };
}

/**
 * The fields of a rule Flagship evaluates, in a canonical form. Anything else
 * the API returns, a missing or `null` rollout, the default rollout attribute,
 * and the order of a rule's conditions or of `AND`/`OR` clauses don't make two
 * rules differ.
 */
const comparableRuleSchema = z
  .object({
    priority: z.number(),
    conditions: z.array(z.json()),
    serve_variation: z.string(),
    rollout: z.json().nullish(),
  })
  .transform(({ rollout, conditions, ...rule }) => {
    const normalized = { ...rule, conditions: normalizeConditions(conditions) };

    return rollout === null || rollout === undefined
      ? normalized
      : { ...normalized, rollout: normalizeRollout(rollout) };
  });

const comparableRulesSchema = z
  .array(comparableRuleSchema)
  .transform((rules) => rules.toSorted((left, right) => left.priority - right.priority));

/**
 * Whether two rule lists evaluate the same, regardless of array order or key
 * order. Remote rules that don't parse always differ, so a sync replaces them.
 */
function areSameRules(
  desired: readonly FlagshipRule[],
  remote: readonly Readonly<Record<string, FeatureFlagJson>>[],
) {
  const left = comparableRulesSchema.safeParse(desired);
  const right = comparableRulesSchema.safeParse(remote);

  return left.success && right.success && isSameFeatureFlagValue(left.data, right.data);
}

export interface FlagshipApiClient {
  listFlags(): Promise<RemoteFlagshipFlag[]>;
  /** One flag, or `undefined` when Flagship has none with that key. */
  getFlag(key: string): Promise<RemoteFlagshipFlag | undefined>;
  createFlag(flag: FlagshipFlagInput): Promise<void>;
  updateFlag(key: string, flag: FlagshipFlagInput): Promise<void>;
  /** Changes only the fields in `patch`, leaving every other field as Flagship has it. */
  patchFlag(key: string, patch: FlagshipFlagPatch): Promise<void>;
  deleteFlag(key: string): Promise<void>;
}

export interface FlagshipApiClientOptions {
  readonly accountId: string;
  readonly appId: string;
  readonly apiToken: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly baseUrl?: string;
}

/** `text` with every occurrence of `secret` replaced. */
export function redactSecret(text: string, secret: string | undefined) {
  return secret ? text.replaceAll(secret, "[redacted]") : text;
}

/** A failed Cloudflare API call. Its message never includes the API token. */
export class FlagshipApiError extends Error {
  override readonly name = "FlagshipApiError";

  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

const cloudflareEnvelopeSchema = z.object({
  success: z.boolean(),
  errors: z
    .array(z.looseObject({ code: z.number().optional(), message: z.string().optional() }))
    .nullish(),
  result: z.unknown().optional(),
  result_info: z.looseObject({ cursor: z.string().nullish() }).nullish(),
});

/** Stops a cursor loop the API never ends. */
const MAX_PAGES = 1000;

/**
 * A client for Flagship's flag endpoints. Every response is validated, and
 * failures are reported with the method, path, and Cloudflare's messages.
 */
export function createFlagshipApiClient({
  accountId,
  appId,
  apiToken,
  fetch = globalThis.fetch,
  baseUrl = "https://api.cloudflare.com/client/v4",
}: FlagshipApiClientOptions): FlagshipApiClient {
  const flagsPath = `/accounts/${encodeURIComponent(accountId)}/flagship/apps/${encodeURIComponent(appId)}/flags`;

  function redact(text: string) {
    return redactSecret(text, apiToken);
  }

  function toRequestInit(
    method: string,
    body: FlagshipFlagInput | FlagshipFlagPatch | undefined,
  ): RequestInit {
    const headers = new Headers({ Authorization: `Bearer ${apiToken}` });

    if (!body) return { method, headers };

    headers.set("Content-Type", "application/json");

    return { method, headers, body: JSON.stringify(body) };
  }

  async function request(
    method: string,
    path: string,
    body?: FlagshipFlagInput | FlagshipFlagPatch,
  ) {
    const label = `${method} ${path.split("?")[0]}`;
    let response: Response;

    try {
      response = await fetch(`${baseUrl}${path}`, toRequestInit(method, body));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);

      throw new FlagshipApiError(redact(`${label} failed: ${reason}`));
    }

    let json: unknown;

    try {
      json = await response.json();
    } catch {
      throw new FlagshipApiError(
        redact(`${label} returned ${response.status} without a JSON body`),
        response.status,
      );
    }

    const envelope = cloudflareEnvelopeSchema.safeParse(json);

    if (!envelope.success) {
      throw new FlagshipApiError(
        redact(`${label} returned ${response.status} with an unexpected body`),
        response.status,
      );
    }

    if (!response.ok || !envelope.data.success) {
      const messages = (envelope.data.errors ?? [])
        .map((error) => [error.code, error.message].filter(Boolean).join(" "))
        .filter(Boolean);

      const detail = messages.length > 0 ? `: ${messages.join("; ")}` : "";

      throw new FlagshipApiError(
        redact(`${label} failed with ${response.status}${detail}`),
        response.status,
      );
    }

    return envelope.data;
  }

  return {
    async listFlags() {
      const flags: RemoteFlagshipFlag[] = [];
      const seenCursors = new Set<string>();
      let cursor: string | undefined;

      for (let page = 0; page < MAX_PAGES; page++) {
        const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
        const envelope = await request("GET", `${flagsPath}${query}`);
        // A page without a `result` list fails: read as empty, it would make
        // every flag look missing and plan a create for each.
        const parsed = z.array(remoteFlagshipFlagSchema).safeParse(envelope.result);

        if (!parsed.success) {
          throw new FlagshipApiError(
            redact(
              `GET ${flagsPath} returned flags in an unexpected shape: ${z.prettifyError(parsed.error)}`,
            ),
          );
        }

        flags.push(...parsed.data);
        cursor = envelope.result_info?.cursor ?? undefined;

        if (!cursor) return flags;

        if (seenCursors.has(cursor)) {
          throw new FlagshipApiError(`GET ${flagsPath} returned a cursor it already returned`);
        }

        seenCursors.add(cursor);
      }

      throw new FlagshipApiError(`GET ${flagsPath} returned more than ${MAX_PAGES} pages`);
    },
    async getFlag(key) {
      const path = `${flagsPath}/${encodeURIComponent(key)}`;
      let envelope: z.output<typeof cloudflareEnvelopeSchema>;

      try {
        envelope = await request("GET", path);
      } catch (error) {
        if (error instanceof FlagshipApiError && error.status === 404) return undefined;

        throw error;
      }

      const parsed = remoteFlagshipFlagSchema.safeParse(envelope.result);

      if (!parsed.success) {
        throw new FlagshipApiError(
          redact(
            `GET ${path} returned a flag in an unexpected shape: ${z.prettifyError(parsed.error)}`,
          ),
        );
      }

      return parsed.data;
    },
    async createFlag(flag) {
      await request("POST", flagsPath, flag);
    },
    async updateFlag(key, flag) {
      await request("PUT", `${flagsPath}/${encodeURIComponent(key)}`, flag);
    },
    async patchFlag(key, { metadata }) {
      await request("PATCH", `${flagsPath}/${encodeURIComponent(key)}`, { metadata });
    },
    async deleteFlag(key) {
      try {
        await request("DELETE", `${flagsPath}/${encodeURIComponent(key)}`);
      } catch (error) {
        // Already gone, which is what the delete wanted.
        if (error instanceof FlagshipApiError && error.status === 404) return;

        throw error;
      }
    },
  };
}

export interface FlagshipSyncResult {
  /**
   * What the sync did, or would do on a dry run. When applied, each action is
   * the one taken after re-reading the flag, which can differ from the first
   * plan when the flag changed in the meantime.
   */
  readonly plan: FlagshipSyncPlan;
  /** Whether the plan's writes were sent. False on a dry run or a conflict. */
  readonly applied: boolean;
}

/**
 * Lists the remote flags, plans, and applies the writes in order: creates,
 * updates, then deletes. A type mismatch in the listing stops the sync before
 * any write, and the first failed write stops the rest.
 *
 * Another sync, such as a preview's, can change Flagship between the list and
 * a write, so each write re-checks the flag first:
 *
 * - A create that finds the key taken (`409`) reads the flag and plans it
 *   again: it may now be unchanged, deferred, an update, or a type mismatch.
 *   If the flag is already gone when read (`404`), the create is retried once,
 *   and a second `409` fails the sync.
 * - An update reads the flag right before its `PUT`, keeping metadata added
 *   since the list, and skips the write when nothing differs any more. If the
 *   flag is gone (`404`), it is created instead, with the same `409` handling.
 * - A promotion under `createOnly` reads the draft right before writing, and
 *   sends a `PATCH` with only its metadata, minus the draft marker, so a rule
 *   or variation another writer added since is never overwritten. If the flag
 *   is gone it is created; if it is no longer a draft of the right type it is
 *   planned again.
 * - A recreate reads the draft right before its `DELETE`, and plans it again
 *   unless it is still a draft of another type: a draft promoted since is
 *   never deleted. The create that follows has the same `409` handling, except
 *   that a draft of another type found then is a conflict, not another recreate.
 *   A first create's `409` that finds a draft of another type recreates it
 *   once, so another PR's abandoned draft created after the list never blocks
 *   `main`.
 * - A delete reads the flag right before its `DELETE`, and skips flags already
 *   gone or no longer tagged as managed by this sync.
 *
 * A type mismatch found this way is reported in `conflicts`; the other flags
 * still sync.
 */
export async function runFlagshipSync({
  client,
  desired,
  options,
  dryRun,
  trustedForCreate,
}: {
  client: FlagshipApiClient;
  desired: readonly DesiredFlagshipFlag[];
  options: FlagshipSyncOptions;
  dryRun: boolean;
  /** See `planFlagshipSync`. */
  trustedForCreate?: FlagshipTrustedFlags;
}): Promise<FlagshipSyncResult> {
  assertCompatibleOptions(options);

  const plan = planFlagshipSync(desired, await client.listFlags(), options, trustedForCreate);

  if (dryRun || plan.conflicts.length > 0) return { plan, applied: false };

  const desiredByKey = new Map(desired.map((flag) => [flag.key, flag]));
  const actions = new Map(plan.actions.map((action) => [action.key, action]));
  const conflicts = [...plan.conflicts];

  /**
   * Records the outcome of a re-planned flag, writing it if it needs a write.
   * Without `allowRecreate`, a draft of another type is a conflict.
   */
  async function settle(
    flag: DesiredFlagshipFlag,
    fresh: RemoteFlagshipFlag | undefined,
    { allowRecreate = true }: { allowRecreate?: boolean } = {},
  ) {
    const planned = planFlag(flag, fresh, options, trustedForCreate);

    if (planned.type === "type-mismatch" || (planned.type === "recreate" && !allowRecreate)) {
      actions.delete(flag.key);
      conflicts.push({
        type: "type-mismatch",
        key: flag.key,
        expected: flag.type,
        actual: planned.type === "recreate" ? planned.previousType : planned.actual,
      });

      return;
    }

    actions.set(flag.key, planned);

    if (planned.type === "create") {
      await createWithConflictHandling(planned);
    } else if (planned.type === "update") {
      await client.updateFlag(planned.key, planned.flag);
    } else if (planned.type === "promote") {
      await client.patchFlag(planned.key, { metadata: planned.metadata });
    } else if (planned.type === "recreate") {
      await client.deleteFlag(planned.key);
      // A draft of another type that reappears after the delete is a conflict, so this never loops.
      await createWithConflictHandling(
        { type: "create", key: planned.key, flag: planned.flag },
        { allowRecreate: false },
      );
    }
  }

  /**
   * Creates a flag. On a `409`, re-reads it and plans it again; when the
   * competing flag is already gone by then (`404`), retries the create once.
   * A `409` on the retry means the key keeps flipping between taken and free,
   * so it fails the sync even if the flag exists by now. With `allowRecreate`,
   * a draft of another type found on a `409` is recreated once; without it,
   * that draft is a conflict.
   */
  async function createWithConflictHandling(
    action: Extract<FlagshipSyncAction, { type: "create" }>,
    { allowRecreate = true }: { allowRecreate?: boolean } = {},
  ) {
    for (let attempt = 1; ; attempt++) {
      try {
        await client.createFlag(action.flag);

        return;
      } catch (error) {
        // Flagship rejects a create with 409 when the key already exists.
        if (!(error instanceof FlagshipApiError && error.status === 409)) throw error;

        if (attempt >= 2) throw error;

        const fresh = await client.getFlag(action.key);

        // `settle` only creates when the flag is missing, and its recreate never
        // recreates again, so this never loops.
        if (fresh) {
          await settle(desiredFlag(desiredByKey, action.key), fresh, { allowRecreate });

          return;
        }
      }
    }
  }

  for (const type of ["create", "recreate", "update", "promote", "delete"] as const) {
    for (const action of plan.actions) {
      if (action.type !== type) continue;

      switch (action.type) {
        case "create":
          await createWithConflictHandling(action);
          break;

        case "recreate":
        case "update":
        case "promote":
          await settle(desiredFlag(desiredByKey, action.key), await client.getFlag(action.key));
          break;
        case "delete": {
          const fresh = await client.getFlag(action.key);

          if (!fresh) {
            actions.delete(action.key);
          } else if (!isManagedFlag(fresh)) {
            actions.set(action.key, { type: "orphan", key: action.key, managed: false });
          } else {
            await client.deleteFlag(action.key);
          }

          break;
        }
      }
    }
  }

  return { plan: { actions: [...actions.values()], conflicts }, applied: true };
}

function desiredFlag(desiredByKey: ReadonlyMap<string, DesiredFlagshipFlag>, key: string) {
  const flag = desiredByKey.get(key);

  if (!flag) throw new Error(`Feature flag "${key}" was planned but isn't desired`);

  return flag;
}

/** A readable report of a sync, one line per flag that needs attention. */
export function formatFlagshipSyncSummary({ plan, applied }: FlagshipSyncResult, dryRun: boolean) {
  const lines: string[] = [];
  const verb = (done: string, planned: string) => (applied ? done : planned);

  const count = (type: FlagshipSyncAction["type"]) =>
    plan.actions.filter((action) => action.type === type).length;

  for (const action of plan.actions) {
    switch (action.type) {
      case "create":
        lines.push(`+ ${action.key}: ${verb("created", "would create")}`);
        break;
      case "update":
        lines.push(
          `~ ${action.key}: ${verb("updated", "would update")} ${action.changes.join(", ")}`,
        );
        break;
      case "recreate":
        lines.push(
          `± ${action.key}: ${verb("recreated", "would recreate")} draft preview flag (was ${action.previousType})${action.flag.metadata[FLAGSHIP_PREVIEW_METADATA_KEY] === true ? "" : ", promoted"}`,
        );
        break;
      case "promote":
        lines.push(
          `~ ${action.key}: ${verb("promoted", "would promote")} draft preview flag (metadata only)`,
        );
        break;
      case "deferred-update":
        lines.push(
          `~ ${action.key}: would update ${action.changes.join(", ")} on merge to main (deferred)`,
        );
        break;
      case "delete":
        lines.push(`- ${action.key}: ${verb("deleted", "would delete")}`);
        break;
      case "orphan":
        lines.push(
          `? ${action.key}: in Flagship but not in code${action.managed ? " (pass --prune to delete it)" : " (not managed by this sync, left alone)"}`,
        );
        break;
      case "unchanged":
        break;
    }
  }

  for (const conflict of plan.conflicts) {
    lines.push(
      `! ${conflict.key}: Flagship variations are ${conflict.actual}, but the registry declares ${conflict.expected}`,
    );
  }

  const prefix = dryRun ? "Dry run: " : "";

  lines.push(
    `${prefix}${count("create")} created, ${count("recreate")} recreated, ${count("update")} updated, ${count("promote")} promoted, ${count("deferred-update")} deferred, ${count("unchanged")} unchanged, ${count("orphan")} orphaned, ${count("delete")} deleted, ${plan.conflicts.length} type mismatches${applied || dryRun ? "" : " (nothing written)"}`,
  );

  return lines.join("\n");
}

export interface FlagshipTarget {
  readonly accountId: string;
  readonly appId: string;
}

const wranglerFlagshipConfigSchema = z.object({
  account_id: z.string().min(1).optional(),
  flagship: z.array(z.object({ binding: z.string(), app_id: z.string().min(1) })).optional(),
});

/** The binding whose Flagship app the Worker evaluates. */
const FLAGSHIP_BINDING = "FLAGS";

/**
 * The account and Flagship app to sync, from `wrangler.jsonc`'s `account_id`
 * and `FLAGS` binding. `CLOUDFLARE_ACCOUNT_ID` and `FLAGSHIP_APP_ID` override them.
 */
export async function readFlagshipTarget(
  wranglerConfigPath: string | URL,
  env: Readonly<Record<string, string | undefined>>,
): Promise<FlagshipTarget> {
  const config = parseJsonc(
    await readFile(wranglerConfigPath, "utf8"),
    wranglerFlagshipConfigSchema,
  );

  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() || config.account_id;

  const appId =
    env.FLAGSHIP_APP_ID?.trim() ||
    config.flagship?.find((binding) => binding.binding === FLAGSHIP_BINDING)?.app_id;

  if (!accountId) {
    throw new Error(
      "No Cloudflare account: set account_id in wrangler.jsonc or CLOUDFLARE_ACCOUNT_ID",
    );
  }

  if (!appId) {
    throw new Error(
      `No Flagship app: add a "${FLAGSHIP_BINDING}" flagship binding to wrangler.jsonc or set FLAGSHIP_APP_ID`,
    );
  }

  return { accountId, appId };
}

/**
 * Parses JSON with comments and trailing commas with `jsonc-parser`, as
 * Wrangler reads `wrangler.jsonc`, and validates it with `schema`. Any syntax
 * error fails, rather than being skipped as `jsonc-parser` would by default.
 */
export function parseJsonc<Schema extends z.ZodType>(
  text: string,
  schema: Schema,
): z.output<Schema> {
  const errors: ParseError[] = [];

  const json: unknown = parseJsoncText(text, errors, {
    allowTrailingComma: true,
    disallowComments: false,
  });

  const [error] = errors;

  if (error) {
    throw new SyntaxError(
      `Invalid JSONC: ${printParseErrorCode(error.error)} at offset ${error.offset}`,
    );
  }

  return schema.parse(json);
}

/** The CLI's options. Mutable only so `parseFlagshipSyncArgs` can fill them in. */
export interface FlagshipSyncCliOptions {
  help: boolean;
  dryRun: boolean;
  createOnly: boolean;
  prune: boolean;
  /** Write the desired flags to this path and exit, without contacting Cloudflare. */
  exportDesired: string | undefined;
  /** Read the desired flags from this path instead of the registries in this checkout. */
  desiredJson: string | undefined;
}

export const FLAGSHIP_SYNC_USAGE = `Usage: sync-flagship-flags [--dry-run] [--create-only | --prune] [--desired-json <path>]
       sync-flagship-flags --export-desired <path>

Syncs the feature flag registries and flagshipStates.ts to Cloudflare Flagship.

  --dry-run                List remote flags and print the plan without writing.
  --create-only            Create missing flags, recreate a sync-owned draft preview
                           flag whose type changed, and promote sync-owned draft
                           flags (dropping only the draft marker) unless
                           --desired-json is given; report other changes to
                           existing flags as deferred. Pull request previews and
                           production deploys use this.
  --prune                  Delete flags this sync created that are no longer in code.
  --export-desired <path>  Validate the desired flags and write them to <path> as
                           JSON. Needs no token and never contacts Cloudflare.
  --desired-json <path>    Sync the flags in <path>, written by --export-desired,
                           instead of this checkout's registries. They are
                           validated again; the target still comes from this
                           checkout's wrangler.jsonc. With --create-only, a
                           missing flag this checkout declares is created with
                           this checkout's state, and only new keys take the
                           file's; changes to existing flags are reported
                           against the file's state.
  --help                   Show this help.

Needs CLOUDFLARE_API_TOKEN with Flagship read and write access (read is enough
with --dry-run), except with --export-desired. The account and app come from wrangler.jsonc, overridable with
CLOUDFLARE_ACCOUNT_ID and FLAGSHIP_APP_ID.`;

/** Parses the CLI's arguments, rejecting unknown flags and invalid combinations. */
export function parseFlagshipSyncArgs(args: readonly string[]): FlagshipSyncCliOptions {
  const options: FlagshipSyncCliOptions = {
    help: false,
    dryRun: false,
    createOnly: false,
    prune: false,
    exportDesired: undefined,
    desiredJson: undefined,
  };

  const readPath = (index: number, name: string) => {
    const value = args[index + 1];

    if (value === undefined || value === "" || value.startsWith("--")) {
      throw new Error(`${name} needs a path\n\n${FLAGSHIP_SYNC_USAGE}`);
    }

    return value;
  };

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];

    switch (arg) {
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--create-only":
        options.createOnly = true;
        break;
      case "--prune":
        options.prune = true;
        break;
      case "--export-desired":
        options.exportDesired = readPath(index, arg);
        index++;
        break;
      case "--desired-json":
        options.desiredJson = readPath(index, arg);
        index++;
        break;
      // `vp run task -- --flag` may forward the separator itself.
      case "--":
        break;
      default:
        throw new Error(`Unknown argument "${arg}"\n\n${FLAGSHIP_SYNC_USAGE}`);
    }
  }

  if (options.help) return options;

  assertCompatibleOptions(options);

  if (
    options.exportDesired !== undefined &&
    (options.dryRun || options.createOnly || options.prune || options.desiredJson !== undefined)
  ) {
    throw new Error(
      "--export-desired only writes the desired flags: it can't be combined with other options",
    );
  }

  return options;
}

/**
 * The message the CLI prints for a failure, with the API token removed even
 * when it reached the message some other way, such as an echoed response.
 */
export function formatFlagshipSyncError(error: Error, apiToken: string | undefined) {
  return redactSecret(error.message, apiToken?.trim());
}
