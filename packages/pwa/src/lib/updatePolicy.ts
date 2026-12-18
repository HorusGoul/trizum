import { z } from "zod";
import { isAppVersion } from "./appVersion.ts";
import type { RefreshFeatureFlags } from "./featureFlags/featureFlagsState.ts";

const cutoffSchema = z.string().trim().refine(isAppVersion);

export interface UpdatePolicy {
  forceUpdateUpToVersion: string | null;
  latestVersion: string | null;
}

/**
 * Wait for a known session before settling the launch check. After a failed
 * refresh, ignore cached flags so an offline client can always open the app.
 */
export async function loadUpdatePolicy(
  refreshFlags: RefreshFeatureFlags | null,
): Promise<UpdatePolicy | null> {
  if (!refreshFlags) return null;

  const response = await refreshFlags();
  const cutoff = cutoffSchema.safeParse(response?.flags.forceUpdateUpToVersion?.value);

  return {
    forceUpdateUpToVersion: cutoff.success ? cutoff.data : null,
    latestVersion: response?.latestVersion ?? null,
  };
}
