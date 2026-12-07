import type { AppConfig } from "./api/appConfigContract.ts";
import { getLogger } from "./log.ts";
import { trizumApiClient, type TrizumApiClient } from "./trizumApiClient.ts";

const logger = getLogger("lib", "appConfig");

const APP_CONFIG_TIMEOUT_MS = 10_000;

export type { AppConfig };

export type LoadAppConfig = () => Promise<AppConfig | null>;

/**
 * Reads the Worker's client configuration. Offline, failed, or malformed
 * responses resolve to `null`, which callers treat as "no forced update".
 * Nothing is persisted: each launch and foreground asks again.
 */
export async function loadAppConfig(
  client: Pick<TrizumApiClient, "appConfig"> = trizumApiClient,
  timeoutMs = APP_CONFIG_TIMEOUT_MS,
): Promise<AppConfig | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      client.appConfig.get(),
      new Promise<null>((resolve) => {
        // A stalled network must not hold back the update checks that wait on this.
        timeout = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } catch (error) {
    logger.debug("App config is unavailable", { error });

    return null;
  } finally {
    clearTimeout(timeout);
  }
}
