import { ErrorCode } from "@openfeature/core";
import { z } from "zod";
import { isAppVersion } from "../appVersion";
import { SUPPORTED_LOCALES } from "../locales";

export const FEATURE_FLAG_PLATFORMS = ["web", "ios", "android"] as const;

export type FeatureFlagPlatform = (typeof FEATURE_FLAG_PLATFORMS)[number];

/**
 * A random identifier the app keeps on the device; never an account, party, or
 * document ID. The Worker always targets it as `anon:<key>`, so it can never
 * collide with an account's `user:<id>`.
 */
export const anonymousTargetingKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,64}$/, "Expected a random anonymous identifier");

/**
 * Non-sensitive hints the app may send. The Worker adds identity and location
 * itself, so a client can't claim another account or country.
 */
export const featureFlagsClientContextSchema = z.strictObject({
  platform: z.enum(FEATURE_FLAG_PLATFORMS),
  appVersion: z.string().refine(isAppVersion, "Expected an x.y.z version").optional(),
  locale: z.enum(SUPPORTED_LOCALES).optional(),
  /**
   * Used only while signed out, and only when the request carries no Do Not
   * Track or Global Privacy Control header.
   */
  targetingKey: anonymousTargetingKeySchema.optional(),
});

export const featureFlagsRequestSchema = z.strictObject({
  context: featureFlagsClientContextSchema,
});

/** Object values are checked against each flag's own schema on both ends. */
const featureFlagValueSchema = z.union([
  z.boolean(),
  z.string(),
  z.number(),
  z.record(z.string(), z.unknown()),
]);

/** OpenFeature's error codes; a raw provider message never crosses the contract. */
export const featureFlagErrorCodeSchema = z.enum(ErrorCode);

export const featureFlagEvaluationSchema = z.object({
  value: featureFlagValueSchema,
  variant: z.string().optional(),
  reason: z.string().optional(),
  /** Set when evaluation failed and `value` is the registry default. */
  errorCode: featureFlagErrorCodeSchema.optional(),
});

export const featureFlagsResponseSchema = z.object({
  /**
   * The account the Worker verified from the session, or `null` when signed
   * out. The app discards a response for any other account than the one it
   * asked for, such as after an expired cookie or a switch in another tab.
   */
  userId: z.string().min(1).nullable(),
  /** The serving Worker's build version. Older Workers may omit it. */
  latestVersion: z.string().refine(isAppVersion).optional(),
  /** One entry per client flag; the Worker never includes keys outside the client allowlist. */
  flags: z.record(z.string(), featureFlagEvaluationSchema),
});

/**
 * Reads a flags response: the envelope must be valid, but a malformed flag
 * entry is dropped on its own, so that flag uses its default while its healthy
 * siblings still apply.
 */
export const lenientFeatureFlagsResponseSchema = featureFlagsResponseSchema
  .extend({
    latestVersion: featureFlagsResponseSchema.shape.latestVersion.catch(undefined),
    flags: z.record(z.string(), z.unknown()),
  })
  .transform(({ flags, ...metadata }): FeatureFlagsResponse => {
    const evaluations: FeatureFlagsResponse["flags"] = {};

    for (const [key, entry] of Object.entries(flags)) {
      const parsed = featureFlagEvaluationSchema.safeParse(entry);

      if (parsed.success) evaluations[key] = parsed.data;
    }

    return { ...metadata, flags: evaluations };
  });

export const featureFlagsErrorResponseSchema = z.object({ error: z.string() });

export type FeatureFlagsClientContext = z.infer<typeof featureFlagsClientContextSchema>;

export type FeatureFlagsRequest = z.infer<typeof featureFlagsRequestSchema>;

export type FeatureFlagEvaluation = z.infer<typeof featureFlagEvaluationSchema>;

export type FeatureFlagsResponse = z.infer<typeof featureFlagsResponseSchema>;
