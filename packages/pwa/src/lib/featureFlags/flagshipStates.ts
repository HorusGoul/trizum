import { clientFeatureFlags } from "./clientFlags.ts";
import { defineFlagshipFlagStates, type FeatureFlagRegistries } from "./flagshipConfig.ts";
import { serverFeatureFlags } from "./serverFlags.ts";

/** Every registry the Worker evaluates, by scope. */
export const featureFlagRegistries = {
  client: clientFeatureFlags,
  server: serverFeatureFlags,
} as const satisfies FeatureFlagRegistries;

/**
 * The Flagship state of each flag, applied by `.github/workflows/flagship-sync.yml`
 * on every merge to `main`, without deploying the Worker. A flag left out is
 * enabled with no rules and serves its registry default. Pull request previews
 * create new flags but never change existing ones until the merge.
 *
 * Turn a boolean flag on for everyone:
 *
 * ```ts
 * newBalances: { default_variation: "on" },
 * ```
 *
 * Kill a flag: every context gets `default_variation`, and rules are skipped:
 *
 * ```ts
 * newBalances: { enabled: false },
 * ```
 *
 * Add variations, then target them with rules. Rules run by ascending
 * `priority` (assigned from 1 when omitted); conditions match context
 * attributes, nest with `logical_operator`, and `rollout` serves a share:
 *
 * ```ts
 * receiptLimits: {
 *   variations: { standard: { perMinute: 1 }, generous: { perMinute: 5 } },
 *   default_variation: "standard",
 *   rules: [
 *     {
 *       conditions: [{ attribute: "platform", operator: "in", value: ["ios", "android"] }],
 *       serve_variation: "generous",
 *     },
 *     {
 *       conditions: [
 *         {
 *           logical_operator: "OR",
 *           clauses: [
 *             { attribute: "country", operator: "equals", value: "ES" },
 *             { attribute: "locale", operator: "starts_with", value: "es" },
 *           ],
 *         },
 *       ],
 *       serve_variation: "generous",
 *       rollout: { percentage: 25 },
 *     },
 *   ],
 * },
 * ```
 */
export const flagshipFlagStates = defineFlagshipFlagStates(featureFlagRegistries, {
  forceUpdateUpToVersion: { variations: { default: "" } },
  wrapped2026: {
    default_variation: "off",
    rules: [
      {
        conditions: [
          {
            attribute: "targetingKey",
            operator: "equals",
            value: "user:eUp1LzjynR4aMrmxyb8TfjSQLKJwUWj4",
          },
        ],
        serve_variation: "on",
      },
    ],
  },
});
