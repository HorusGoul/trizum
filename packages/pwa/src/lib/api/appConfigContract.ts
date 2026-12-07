import { z } from "zod";
import { isAppVersion } from "../appVersion";

const appVersionSchema = z.string().refine(isAppVersion, "Expected an x.y.z version");

export const appConfigSchema = z.object({
  /** Clients at this version or older must update when an update is available; `null` is off. */
  forceUpdateUpToVersion: appVersionSchema.nullable(),
  /** The app version the serving Worker was built from. */
  latestVersion: appVersionSchema,
});

export type AppConfig = z.infer<typeof appConfigSchema>;
