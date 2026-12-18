import { defineFeatureFlags } from "./registry.ts";

/**
 * Flags the Worker evaluates for the app through `POST /api/flags`. This is the
 * allowlist: the Worker never evaluates any other key for a client, so a flag
 * meant only for Worker code belongs in `serverFlags.ts` instead.
 *
 * Add a flag as one entry, for example:
 *
 * ```ts
 * newBalances: {
 *   type: "boolean",
 *   defaultValue: false,
 *   description: "Shows the redesigned balances screen.",
 * },
 * receiptLimits: {
 *   type: "object",
 *   schema: z.object({ perMinute: z.number().int().positive() }),
 *   defaultValue: { perMinute: 1 },
 *   description: "Receipt scans each account may start per minute.",
 * },
 * ```
 */
export const clientFeatureFlags = defineFeatureFlags({
  forceUpdateUpToVersion: {
    type: "string",
    defaultValue: "",
    description: "Require updates through this x.y.z version. Empty turns it off.",
  },
  wrapped2026: {
    type: "boolean",
    defaultValue: false,
    description: "Enables the per-group 2026 Wrapped year-in-review story.",
  },
});

export type ClientFeatureFlags = typeof clientFeatureFlags;
