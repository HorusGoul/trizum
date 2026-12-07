import { OpenAPIHono } from "@hono/zod-openapi";
import { getAppConfigRoute } from "../contracts/app-config";
import type { ApiHonoEnv } from "../env";
import { isAppVersion } from "../../src/lib/appVersion";
import { appConfigSchema } from "../../src/lib/api/appConfigContract";

/** An empty or malformed limit turns forced updates off. */
export function parseForceUpdateUpToVersion(value: string | undefined): string | null {
  const version = value?.trim() ?? "";

  return isAppVersion(version) ? version : null;
}

export function createAppConfigRoute({
  latestVersion = import.meta.env.VITE_APP_VERSION,
}: { latestVersion?: string } = {}) {
  return new OpenAPIHono<ApiHonoEnv>().openapi(getAppConfigRoute, (c) => {
    const config = appConfigSchema.parse({
      forceUpdateUpToVersion: parseForceUpdateUpToVersion(c.env?.FORCE_UPDATE_UP_TO_VERSION),
      latestVersion,
    });

    // Short-lived so a changed limit reaches clients within a minute.
    c.header("Cache-Control", "public, max-age=60");

    return c.json(config, 200);
  });
}

export const appConfigRoute = createAppConfigRoute();

export type AppConfigRoute = typeof appConfigRoute;
