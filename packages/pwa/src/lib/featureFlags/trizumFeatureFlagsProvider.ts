import {
  OpenFeatureEventEmitter,
  ProviderEvents,
  StandardResolutionReasons,
  ErrorCode,
  type EvaluationContext,
  type JsonValue,
  type Provider,
  type ResolutionDetails,
} from "@openfeature/web-sdk";
import { hasPrivacySignal } from "@trizum/analytics";
import { z } from "zod";
import {
  anonymousTargetingKeySchema,
  FEATURE_FLAG_PLATFORMS,
  featureFlagEvaluationSchema,
  type FeatureFlagEvaluation,
  type FeatureFlagsRequest,
  type FeatureFlagsResponse,
} from "../api/featureFlagsContract.ts";
import { isAppVersion } from "../appVersion.ts";
import { SUPPORTED_LOCALES } from "../locales.ts";
import { getLogger } from "../log.ts";
import { clientFeatureFlags } from "./clientFlags.ts";
import {
  getFeatureFlagDefinition,
  isSameFeatureFlagValue,
  parseFeatureFlagValue,
  type FeatureFlagWireValue,
  type FeatureFlagRegistry,
  type FeatureFlagValueType,
} from "./registry.ts";

const logger = getLogger("lib", "featureFlags");

/** The OpenFeature domain the app's provider is registered under. */
export const FEATURE_FLAGS_DOMAIN = "trizum";

const CACHE_KEY_PREFIX = "trizum.feature-flags.v2.";
export const ANONYMOUS_ID_KEY = "trizum.feature-flags.anonymous-id.v1";
const ANONYMOUS_BUCKET = "anonymous";
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * The OpenFeature context the app sets. `userId` is the signed-in account and
 * only selects which snapshot to read and which account a response must be
 * for: the Worker identifies the account from the session itself.
 */
export const featureFlagsAppContextSchema = z.object({
  userId: z.string().min(1).optional().catch(undefined),
  /**
   * The session is still loading or could not be read. Without a `userId`,
   * flags use their defaults and the Worker isn't asked until it is known.
   */
  sessionPending: z.boolean().optional().catch(undefined),
  platform: z.enum(FEATURE_FLAG_PLATFORMS).catch("web"),
  appVersion: z.string().refine(isAppVersion).optional().catch(undefined),
  locale: z.enum(SUPPORTED_LOCALES).optional().catch(undefined),
});

export type FeatureFlagsAppContext = z.infer<typeof featureFlagsAppContextSchema>;

/**
 * Everything a snapshot was evaluated for. A snapshot only serves the exact
 * targeting it was fetched with, so an upgrade, a language or platform change,
 * or a privacy opt-out falls back to defaults until the next refresh lands.
 */
const snapshotTargetingSchema = z.object({
  /** `anonymous` sent a device key; `private` was signed out under a privacy signal. */
  mode: z.enum(["account", "anonymous", "private"]),
  platform: z.enum(FEATURE_FLAG_PLATFORMS),
  appVersion: z.string().nullable(),
  locale: z.string().nullable(),
  /**
   * The device key an `anonymous` snapshot was evaluated with, `null` in the
   * other modes. A snapshot for a key that was since removed or replaced is
   * never served.
   */
  anonymousId: z.string().nullable(),
});

type SnapshotTargeting = z.infer<typeof snapshotTargetingSchema>;

/**
 * A stored snapshot's envelope. Its flags are checked one by one, so one
 * malformed entry is dropped while its siblings still serve offline.
 */
const cachedSnapshotSchema = z.object({
  version: z.literal(2),
  fetchedAt: z.number(),
  targeting: snapshotTargetingSchema,
  flags: z.record(z.string(), z.unknown()),
});

interface CachedSnapshot extends Omit<z.infer<typeof cachedSnapshotSchema>, "flags"> {
  flags: Record<string, FeatureFlagEvaluation>;
}

interface Snapshot extends CachedSnapshot {
  /** Read from local storage this session, so its values may be out of date. */
  fromCache: boolean;
}

interface Target {
  /** The storage bucket: one per account, plus one for signed-out use. */
  bucket: string;
  targeting: SnapshotTargeting;
  /** Identifies the bucket and targeting together. */
  key: string;
}

export type EvaluateFeatureFlags = (
  request: FeatureFlagsRequest,
  signal: AbortSignal,
) => Promise<FeatureFlagsResponse>;

export type FeatureFlagsStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface TrizumFeatureFlagsProviderOptions {
  /** Asks the Worker, usually `trizumApiClient.featureFlags.evaluate`. */
  evaluate: EvaluateFeatureFlags;
  registry?: FeatureFlagRegistry;
  /** `null` keeps snapshots in memory only. */
  storage?: FeatureFlagsStorage | null;
  timeoutMs?: number;
  hasPrivacySignal?: () => boolean;
  createAnonymousId?: () => string;
  now?: () => number;
}

interface InFlightRequest {
  key: string;
  sequence: number;
  controller: AbortController;
  promise: Promise<FeatureFlagsResponse | void>;
  /** The request failed, so its snapshot is still the one from before it. */
  failed: boolean;
}

export interface FeatureFlagsRefreshOptions {
  /** Keeps a snapshot fetched for the same context less than this long ago. */
  maxAgeMs?: number;
  /**
   * When an identical request is already out and then fails, refreshes once
   * more after it, unless a newer refresh or `onClose` came first. For a signal
   * that the network is back, which an earlier offline request can't see.
   */
  retryOnInFlightFailure?: boolean;
}

/**
 * Resolves flags from the last snapshot the Worker evaluated for the current
 * session and targeting, kept per account (or `anonymous`) in local storage,
 * so the first render works offline and one account never reads another's
 * flags. Without a matching snapshot every flag uses its default. Refreshes
 * run in the background and emit `ConfigurationChanged` when a flag's
 * effective evaluation changes.
 */
export class TrizumFeatureFlagsProvider implements Provider {
  readonly metadata = { name: "trizum" } as const;
  readonly runsOn = "client";
  readonly events = new OpenFeatureEventEmitter();

  readonly #evaluate: EvaluateFeatureFlags;
  readonly #registry: FeatureFlagRegistry;
  readonly #storage: FeatureFlagsStorage | null;
  readonly #timeoutMs: number;
  readonly #hasPrivacySignal: () => boolean;
  readonly #createAnonymousId: () => string;
  readonly #now: () => number;

  /**
   * The snapshot each target key resolved to, `null` for a cache miss. Each
   * entry keeps its targeting mode and device key, so retiring device-keyed
   * targeting, or a key that was removed or replaced, also forgets misses,
   * whose keys hold the device key too.
   */
  readonly #snapshots = new Map<
    string,
    {
      mode: SnapshotTargeting["mode"];
      anonymousId: string | null;
      snapshot: Snapshot | null;
    }
  >();
  /** When each refresh key last landed, and whether it was sent with the device key. */
  readonly #lastRefreshedAt = new Map<string, { at: number; anonymous: boolean }>();
  #anonymousId: string | undefined;
  /** The device key couldn't be stored, so only the copy in memory has it. */
  #anonymousIdUnpersisted = false;
  #activeContext: FeatureFlagsAppContext | undefined;
  #inFlight: InFlightRequest | undefined;
  #sequence = 0;
  readonly #pendingListeners = new Set<() => void>();

  constructor({
    evaluate,
    registry = clientFeatureFlags,
    storage = getLocalStorage(),
    timeoutMs = DEFAULT_TIMEOUT_MS,
    hasPrivacySignal: privacySignal = () =>
      typeof navigator !== "undefined" && hasPrivacySignal(navigator),
    createAnonymousId = () => crypto.randomUUID().replaceAll("-", ""),
    now = Date.now,
  }: TrizumFeatureFlagsProviderOptions) {
    this.#evaluate = evaluate;
    this.#registry = registry;
    this.#storage = storage;
    this.#timeoutMs = timeoutMs;
    this.#hasPrivacySignal = privacySignal;
    this.#createAnonymousId = createAnonymousId;
    this.#now = now;
  }

  /** Cancels the refresh in flight, so nothing it or a retry fetches lands after closing. */
  onClose(): Promise<void> {
    this.#sequence++;
    this.#inFlight?.controller.abort();
    this.#inFlight = undefined;
    this.#notifyPendingChange();

    return Promise.resolve();
  }

  /** Subscribes to changes in whether the first flag evaluation for the active context is still pending. */
  subscribePendingChange(listener: () => void): () => void {
    this.#pendingListeners.add(listener);

    return () => {
      this.#pendingListeners.delete(listener);
    };
  }

  /**
   * True while no snapshot has been evaluated for `rawContext` yet and a Worker flag
   * evaluation request is actively in flight.
   */
  isEvaluationPending(rawContext: EvaluationContext): boolean {
    if (Object.keys(this.#registry).length === 0) return false;

    const context = featureFlagsAppContextSchema.parse(rawContext);
    const target = this.#getTarget(context);

    if (!target) return false;

    const snapshot = this.#getSnapshot(target);

    if (snapshot !== null) return false;

    return this.#inFlight !== undefined;
  }

  #notifyPendingChange() {
    for (const listener of this.#pendingListeners) {
      listener();
    }
  }

  /** Switches snapshots at once and refreshes in the background, so flags never wait on the network. */
  onContextChange(_oldContext: EvaluationContext, newContext: EvaluationContext): void {
    void this.refresh(newContext);
  }

  resolveBooleanEvaluation(flagKey: string, defaultValue: boolean, context: EvaluationContext) {
    return this.#resolve("boolean", flagKey, defaultValue, context);
  }

  resolveStringEvaluation(flagKey: string, defaultValue: string, context: EvaluationContext) {
    return this.#resolve("string", flagKey, defaultValue, context);
  }

  resolveNumberEvaluation(flagKey: string, defaultValue: number, context: EvaluationContext) {
    return this.#resolve("number", flagKey, defaultValue, context);
  }

  resolveObjectEvaluation<T extends JsonValue>(
    flagKey: string,
    defaultValue: T,
    context: EvaluationContext,
  ) {
    return this.#resolve("object", flagKey, defaultValue, context);
  }

  /**
   * The targeting key the Worker evaluates `rawContext` with, as Flagship rules
   * see it: `user:<id>` for an account, `anon:<key>` for a signed-out device.
   * Without an account, it is `undefined` while the session is unknown, under a
   * privacy signal, or before a device key exists. Reading it never creates a device key.
   */
  getTargetingKey(rawContext: EvaluationContext): string | undefined {
    const context = featureFlagsAppContextSchema.parse(rawContext);

    if (context.userId !== undefined) return `user:${context.userId}`;

    if (context.sessionPending || this.#hasPrivacySignal()) return undefined;

    const anonymousId = this.#readAnonymousId();

    return anonymousId === undefined ? undefined : `anon:${anonymousId}`;
  }

  /**
   * Asks the Worker for the flags of `context`. A newer refresh cancels an older
   * one and an identical one joins it. With `maxAgeMs`, a snapshot fetched for
   * the same context that recently is kept. Failures keep the current snapshot.
   * Only a fresh, accepted response is returned. Callers that need live values
   * (such as the update check) must never act on an offline snapshot.
   * With `retryOnInFlightFailure`, an identical refresh that is still out and
   * then fails is retried once.
   */
  refresh(
    rawContext: EvaluationContext,
    { maxAgeMs = 0, retryOnInFlightFailure = false }: FeatureFlagsRefreshOptions = {},
  ): Promise<FeatureFlagsResponse | void> {
    const context = featureFlagsAppContextSchema.parse(rawContext);

    this.#activeContext = context;

    // Runs even with an empty registry, so an opt-out still erases a key and snapshot stored earlier.
    this.#retireAnonymousTargetingUnderPrivacySignal(context);

    // Nothing to evaluate: no new device key, no cache, and no request.
    if (Object.keys(this.#registry).length === 0) return Promise.resolve();

    if (context.sessionPending && context.userId === undefined) return Promise.resolve();

    // Signed out without a privacy signal, the snapshot is bound to this device's key.
    if (context.userId === undefined && !this.#hasPrivacySignal()) this.#getAnonymousId();

    // Before the request, which may fail: hooks must not keep showing a retired key's flags.
    this.#retireStaleAnonymousSnapshots(context);

    const target = this.#getTarget(context);

    if (context.sessionPending || !target) return Promise.resolve();

    const request = this.#buildRequest(context, target);
    const key = JSON.stringify([target.key, request]);

    const pending = this.#inFlight;

    if (pending?.key === key) {
      if (!retryOnInFlightFailure) return pending.promise;

      return pending.promise.then((response) => {
        // Only one retry: the first waiter's refresh bumps the sequence, so later ones skip.
        if (!pending.failed || this.#sequence !== pending.sequence) return response;

        return this.refresh(this.#activeContext ?? rawContext, { maxAgeMs });
      });
    }

    const refreshedAt = this.#lastRefreshedAt.get(key);

    if (maxAgeMs > 0 && refreshedAt !== undefined && this.#now() - refreshedAt.at < maxAgeMs) {
      return Promise.resolve();
    }

    this.#inFlight?.controller.abort();

    const sequence = ++this.#sequence;
    const controller = new AbortController();
    const expectedUserId = context.userId ?? null;

    const inFlight: InFlightRequest = {
      key,
      sequence,
      controller,
      promise: Promise.resolve(),
      failed: false,
    };

    inFlight.promise = this.#request(request, controller)
      .then((response) => {
        // A privacy signal that turned on while the request was out erases the device key now.
        this.#retireAnonymousTargetingUnderPrivacySignal(this.#activeContext ?? context);

        if (sequence !== this.#sequence) return;

        this.#retireStaleAnonymousSnapshots(context);

        // An expired cookie or another tab's sign-in answers for someone else; never file that here.
        if (response.userId !== expectedUserId) {
          logger.debug("Feature flags answered for a different session");

          return;
        }

        // A privacy signal, or a device key that was replaced, retires a device-keyed answer.
        if (this.#getTarget(context)?.key !== target.key) {
          logger.debug("Feature flags answered for outdated targeting");

          return;
        }

        this.#lastRefreshedAt.set(key, {
          at: this.#now(),
          anonymous: target.targeting.mode === "anonymous",
        });

        return this.#apply(target, response);
      })
      .catch((error) => {
        inFlight.failed = true;
        this.#retireAnonymousTargetingUnderPrivacySignal(this.#activeContext ?? context);

        if (sequence !== this.#sequence) return;

        this.#retireStaleAnonymousSnapshots(context);
        logger.debug("Feature flags are unavailable", { error });
      })
      .finally(() => {
        if (this.#inFlight?.sequence === sequence) {
          this.#inFlight = undefined;
          this.#notifyPendingChange();
        }
      });

    this.#inFlight = inFlight;
    this.#notifyPendingChange();

    return inFlight.promise;
  }

  async #request(request: FeatureFlagsRequest, controller: AbortController) {
    let timeout: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        this.#evaluate(request, controller.signal),
        new Promise<never>((_, reject) => {
          // A stalled network must not keep a refresh open forever.
          timeout = setTimeout(() => {
            controller.abort();
            reject(new Error("Feature flags timed out"));
          }, this.#timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  /** `undefined` while the session is unknown, when flags must use their defaults. */
  #getTarget(context: FeatureFlagsAppContext): Target | undefined {
    if (context.userId === undefined && context.sessionPending) return undefined;

    const bucket = context.userId === undefined ? ANONYMOUS_BUCKET : `user:${context.userId}`;

    const mode =
      context.userId !== undefined ? "account" : this.#hasPrivacySignal() ? "private" : "anonymous";

    const targeting: SnapshotTargeting = {
      mode,
      platform: context.platform,
      appVersion: context.appVersion ?? null,
      locale: context.locale ?? null,
      // Read, never created: resolving a flag must not mint a device key.
      anonymousId: mode === "anonymous" ? (this.#readAnonymousId() ?? null) : null,
    };

    return { bucket, targeting, key: JSON.stringify([bucket, targeting]) };
  }

  #buildRequest(context: FeatureFlagsAppContext, target: Target): FeatureFlagsRequest {
    const request: FeatureFlagsRequest = { context: { platform: context.platform } };

    if (context.appVersion) request.context.appVersion = context.appVersion;

    if (context.locale) request.context.locale = context.locale;

    // Signed out, a device key keeps rollouts stable unless the browser asks not to be tracked.
    if (target.targeting.mode === "anonymous" && target.targeting.anonymousId !== null) {
      request.context.targetingKey = target.targeting.anonymousId;
    }

    return request;
  }

  #apply(target: Target, response: FeatureFlagsResponse) {
    const flags: Record<string, FeatureFlagEvaluation> = {};

    for (const [key, evaluation] of Object.entries(response.flags)) {
      const parsed = this.#parseEvaluation(key, evaluation);

      if (parsed) flags[key] = parsed;
    }

    const previous = this.#getSnapshot(target);

    const snapshot: Snapshot = {
      version: 2,
      fetchedAt: this.#now(),
      targeting: target.targeting,
      flags,
      fromCache: false,
    };

    this.#snapshots.set(target.key, toSnapshotEntry(target, snapshot));

    // A failed evaluation is a fallback, not a value worth serving later as CACHED.
    this.#persist(target.bucket, {
      version: snapshot.version,
      fetchedAt: snapshot.fetchedAt,
      targeting: snapshot.targeting,
      flags: Object.fromEntries(
        Object.entries(flags).filter(([, evaluation]) => !isFailedEvaluation(evaluation)),
      ),
    });

    const flagsChanged = Object.entries(this.#registry)
      .filter(
        ([key, definition]) =>
          !isSameDetails(
            getDetails(previous, key, definition.defaultValue),
            getDetails(snapshot, key, definition.defaultValue),
          ),
      )
      .map(([key]) => key);

    if (flagsChanged.length > 0) this.#emitChange(flagsChanged);

    return { ...response, flags };
  }

  /**
   * Keeps an evaluation only if it is allowlisted. A failure, including an
   * `ERROR` reason without a code, becomes the registry default with a code,
   * and a value that doesn't fit the registry becomes a `TYPE_MISMATCH`.
   * Valid values are frozen.
   */
  #parseEvaluation(
    key: string,
    evaluation: FeatureFlagEvaluation,
  ): FeatureFlagEvaluation | undefined {
    const definition = getFeatureFlagDefinition(this.#registry, key);

    if (!definition) return undefined;

    if (isFailedEvaluation(evaluation)) {
      return {
        value: definition.defaultValue,
        reason: StandardResolutionReasons.ERROR,
        errorCode: evaluation.errorCode ?? ErrorCode.GENERAL,
      };
    }

    const parsed = parseFeatureFlagValue(definition, evaluation.value);

    if (!parsed.success) {
      return {
        value: definition.defaultValue,
        reason: StandardResolutionReasons.ERROR,
        errorCode: ErrorCode.TYPE_MISMATCH,
      };
    }

    // SAFETY: A parsed registry value is one of the contract's flag value types.
    return { ...evaluation, value: parsed.value as FeatureFlagEvaluation["value"] };
  }

  #emitChange(flagsChanged: string[]) {
    this.events.emit(ProviderEvents.ConfigurationChanged, { flagsChanged });
  }

  #resolve<Value>(
    type: FeatureFlagValueType,
    flagKey: string,
    defaultValue: Value,
    rawContext: EvaluationContext,
  ): ResolutionDetails<Value> {
    const definition = getFeatureFlagDefinition(this.#registry, flagKey);

    if (!definition) {
      return {
        value: defaultValue,
        reason: StandardResolutionReasons.ERROR,
        errorCode: ErrorCode.FLAG_NOT_FOUND,
      };
    }

    if (definition.type !== type) {
      return {
        value: defaultValue,
        reason: StandardResolutionReasons.ERROR,
        errorCode: ErrorCode.TYPE_MISMATCH,
      };
    }

    const target = this.#getTarget(featureFlagsAppContextSchema.parse(rawContext));
    const snapshot = target ? this.#getSnapshot(target) : null;

    // SAFETY: Snapshot values were parsed with this flag's definition, whose type was requested.
    return getDetails(snapshot, flagKey, defaultValue) as ResolutionDetails<Value>;
  }

  #getSnapshot(target: Target): Snapshot | null {
    const known = this.#snapshots.get(target.key);

    if (known !== undefined) return known.snapshot;

    const snapshot = this.#readCache(target);

    this.#snapshots.set(target.key, toSnapshotEntry(target, snapshot));

    return snapshot;
  }

  #readCache(target: Target): Snapshot | null {
    const cached = this.#readStoredSnapshot(target.bucket);

    if (!cached || !isSameTargeting(cached.targeting, target.targeting)) return null;

    const flags: Record<string, FeatureFlagEvaluation> = {};

    for (const [key, evaluation] of Object.entries(cached.flags)) {
      if (isFailedEvaluation(evaluation)) continue;

      const parsed = this.#parseEvaluation(key, evaluation);

      // A stored value that no longer fits the registry is dropped, not served as an error.
      if (parsed && !isFailedEvaluation(parsed)) flags[key] = parsed;
    }

    return { ...cached, flags, fromCache: true };
  }

  #readStoredSnapshot(bucket: string): CachedSnapshot | null {
    try {
      const stored = this.#storage?.getItem(getCacheKey(bucket));

      if (!stored) return null;

      const parsed = cachedSnapshotSchema.safeParse(JSON.parse(stored));

      if (!parsed.success) return null;

      const flags: Record<string, FeatureFlagEvaluation> = {};

      for (const [key, entry] of Object.entries(parsed.data.flags)) {
        const evaluation = featureFlagEvaluationSchema.safeParse(entry);

        if (evaluation.success) flags[key] = evaluation.data;
      }

      return { ...parsed.data, flags };
    } catch (error) {
      logger.debug("Cached feature flags are unreadable", { error });

      return null;
    }
  }

  #persist(bucket: string, snapshot: CachedSnapshot) {
    try {
      this.#storage?.setItem(getCacheKey(bucket), JSON.stringify(snapshot));
    } catch (error) {
      logger.debug("Feature flags could not be cached", { error });
    }
  }

  /**
   * Under Do Not Track or Global Privacy Control, forgets the device key and
   * everything evaluated with it: the key and the keyed snapshot, in memory and
   * in storage, and the refresh times that would let a returning key skip a
   * request. A stored signed-out snapshot that isn't known to be `private` is
   * removed too, since it can't be shown to be free of the key.
   */
  #retireAnonymousTargetingUnderPrivacySignal(context: FeatureFlagsAppContext) {
    if (!this.#hasPrivacySignal()) return;

    this.#anonymousId = undefined;
    this.#anonymousIdUnpersisted = false;

    try {
      this.#storage?.removeItem(ANONYMOUS_ID_KEY);

      if (this.#readStoredSnapshot(ANONYMOUS_BUCKET)?.targeting.mode !== "private") {
        this.#storage?.removeItem(getCacheKey(ANONYMOUS_BUCKET));
      }
    } catch {
      // Storage is unavailable; nothing was kept there.
    }

    for (const [key, refreshed] of this.#lastRefreshedAt) {
      if (refreshed.anonymous) this.#lastRefreshedAt.delete(key);
    }

    const retired: Array<Snapshot | null> = [];

    for (const [key, entry] of this.#snapshots) {
      if (entry.mode !== "anonymous") continue;

      // A miss is forgotten too: its key holds the device key, and opting out may reveal a private cache.
      this.#snapshots.delete(key);
      retired.push(entry.snapshot);
    }

    this.#emitRetiredSnapshotChanges(retired, context);
  }

  /**
   * Forgets snapshots, and misses, for a device key that is no longer the
   * current one, because it was removed or replaced in storage. Resolving
   * already skips them; this compares against the replacement snapshot and
   * tells mounted hooks, which otherwise wait for a refresh that may fail.
   */
  #retireStaleAnonymousSnapshots(context: FeatureFlagsAppContext) {
    const current = this.#readAnonymousId() ?? null;
    const retired: Array<Snapshot | null> = [];

    for (const [key, entry] of this.#snapshots) {
      if (entry.mode !== "anonymous" || entry.anonymousId === current) continue;

      this.#snapshots.delete(key);
      retired.push(entry.snapshot);
    }

    this.#emitRetiredSnapshotChanges(retired, context);
  }

  #emitRetiredSnapshotChanges(retired: Array<Snapshot | null>, context: FeatureFlagsAppContext) {
    // Only signed-out evaluations could have been reading the retired anonymous entries.
    if (retired.length === 0 || context.userId !== undefined) return;

    const nextTarget = this.#getTarget(context);
    const nextSnapshot = nextTarget ? this.#getSnapshot(nextTarget) : null;
    const flagsChanged = new Set<string>();

    for (const previousSnapshot of retired) {
      for (const [flagKey, definition] of Object.entries(this.#registry)) {
        if (
          !isSameDetails(
            getDetails(previousSnapshot, flagKey, definition.defaultValue),
            getDetails(nextSnapshot, flagKey, definition.defaultValue),
          )
        ) {
          flagsChanged.add(flagKey);
        }
      }
    }

    if (flagsChanged.size > 0) this.#emitChange([...flagsChanged]);
  }

  /**
   * The device key, without creating one. Storage is the source of truth, so
   * a key removed or replaced there, by another tab or by clearing site data,
   * stops being served and sent at once, and a key another tab stores is
   * adopted even after this one failed to store its own. Memory only stands in
   * while storage is missing or unreadable, or holds no key because writing
   * ours failed.
   */
  #readAnonymousId() {
    if (!this.#storage) return this.#anonymousId;

    let stored: string | null;

    try {
      stored = this.#storage.getItem(ANONYMOUS_ID_KEY);
    } catch {
      // Unreadable storage can't have changed the key we know.
      return this.#anonymousId;
    }

    if (stored !== null && anonymousTargetingKeySchema.safeParse(stored).success) {
      this.#anonymousId = stored;
      this.#anonymousIdUnpersisted = false;

      return stored;
    }

    if (!this.#anonymousIdUnpersisted) this.#anonymousId = undefined;

    return this.#anonymousId;
  }

  #getAnonymousId() {
    const known = this.#readAnonymousId();

    if (known) return known;

    const anonymousId = this.#createAnonymousId();

    this.#anonymousId = anonymousId;

    try {
      this.#storage?.setItem(ANONYMOUS_ID_KEY, anonymousId);
    } catch {
      // Without storage the key lasts for this session.
      this.#anonymousIdUnpersisted = true;
    }

    return anonymousId;
  }
}

function toSnapshotEntry(target: Target, snapshot: Snapshot | null) {
  return {
    mode: target.targeting.mode,
    anonymousId: target.targeting.anonymousId,
    snapshot,
  };
}

/** The effective evaluation of one flag in `snapshot`, as OpenFeature reports it. */
function getDetails<Value>(
  snapshot: Snapshot | null,
  flagKey: string,
  defaultValue: Value,
): ResolutionDetails<Value | FeatureFlagEvaluation["value"]> {
  const evaluation = snapshot?.flags[flagKey];

  if (!snapshot || !evaluation) {
    return { value: defaultValue, reason: StandardResolutionReasons.DEFAULT };
  }

  if (evaluation.errorCode) {
    return {
      value: defaultValue,
      reason: StandardResolutionReasons.ERROR,
      errorCode: evaluation.errorCode,
    };
  }

  const details: ResolutionDetails<FeatureFlagEvaluation["value"]> = {
    value: evaluation.value,
    reason: snapshot.fromCache
      ? StandardResolutionReasons.CACHED
      : (evaluation.reason ?? StandardResolutionReasons.STATIC),
  };

  if (evaluation.variant !== undefined) details.variant = evaluation.variant;

  return details;
}

function isSameDetails(
  left: ResolutionDetails<FeatureFlagWireValue>,
  right: ResolutionDetails<FeatureFlagWireValue>,
) {
  return (
    isSameFeatureFlagValue(left.value, right.value) &&
    left.variant === right.variant &&
    left.reason === right.reason &&
    left.errorCode === right.errorCode
  );
}

function isSameTargeting(left: SnapshotTargeting, right: SnapshotTargeting) {
  return (
    left.mode === right.mode &&
    left.platform === right.platform &&
    left.appVersion === right.appVersion &&
    left.locale === right.locale &&
    left.anonymousId === right.anonymousId
  );
}

/** A failed evaluation, even one reported only by its `ERROR` reason. */
function isFailedEvaluation(evaluation: FeatureFlagEvaluation) {
  return (
    evaluation.errorCode !== undefined || evaluation.reason === StandardResolutionReasons.ERROR
  );
}

function getCacheKey(bucket: string) {
  return `${CACHE_KEY_PREFIX}${encodeURIComponent(bucket)}`;
}

function getLocalStorage(): FeatureFlagsStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
