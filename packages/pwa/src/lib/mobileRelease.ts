import { z } from "zod";
import type { ExternalHref } from "./externalHref.ts";
import { getLogger } from "./log.ts";

const logger = getLogger("lib", "mobileRelease");

const RELEASE_CHECK_TIMEOUT_MS = 8_000;

/** Unauthenticated GitHub API calls are limited per IP; don't re-ask on every foreground. */
const RELEASE_RECHECK_MS = 15 * 60_000;

const githubReleaseSchema = z.object({
  assets: z.array(z.object({ name: z.string(), state: z.string(), size: z.number() })),
});

function getMobileReleaseTag(version: string) {
  return encodeURIComponent(`@trizum/mobile@${version}`);
}

/** The GitHub release page for a mobile version. */
export function getMobileReleaseUrl(version: string): ExternalHref {
  return `https://github.com/HorusGoul/trizum/releases/tag/${getMobileReleaseTag(version)}`;
}

export type HasMobileReleaseApk = (version: string) => Promise<boolean | null>;

/**
 * Checks the public GitHub API for an `.apk` attached to the mobile release.
 * A release tag can exist before or without its APK, so a tag alone does not
 * mean an install outside Google Play can update. Failures, rate limits and
 * malformed answers resolve to `null` so users can retry immediately.
 */
export function createMobileReleaseApkCheck({
  fetch = (input, init) => globalThis.fetch(input, init),
  timeoutMs = RELEASE_CHECK_TIMEOUT_MS,
  now = Date.now,
}: {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  now?: () => number;
} = {}): HasMobileReleaseApk {
  const results = new Map<string, { hasApk: boolean; checkedAt: number }>();

  async function check(version: string): Promise<boolean | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      // No credentials, cookies or referrer: GitHub only learns which release is asked for.
      const response = await fetch(
        `https://api.github.com/repos/HorusGoul/trizum/releases/tags/${getMobileReleaseTag(version)}`,
        {
          headers: { Accept: "application/vnd.github+json" },
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
        },
      );

      if (response.status !== 200) {
        await response.body?.cancel();

        return response.status === 404 ? false : null;
      }

      const release = githubReleaseSchema.parse(await response.json());

      return (
        // An upload that failed or is still running leaves an asset nobody can install.
        release.assets.some(
          (asset) =>
            asset.name.toLowerCase().endsWith(".apk") &&
            asset.state === "uploaded" &&
            asset.size > 0,
        )
      );
    } catch (error) {
      logger.debug("Mobile release check failed", { error });

      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  return async (version) => {
    const cached = results.get(version);

    if (cached && now() - cached.checkedAt < RELEASE_RECHECK_MS) {
      return cached.hasApk;
    }

    const hasApk = await check(version);

    if (hasApk !== null) results.set(version, { hasApk, checkedAt: now() });

    return hasApk;
  };
}

export const hasMobileReleaseApk = createMobileReleaseApkCheck();
