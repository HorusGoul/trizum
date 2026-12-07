/** A release version as `major.minor.patch`, compared numerically. */
type ParsedVersion = readonly [major: number, minor: number, patch: number];

const VERSION_PATTERN = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

/** Parses a plain `x.y.z` release version. Anything else, including prereleases, is `null`. */
export function parseAppVersion(value: string): ParsedVersion | null {
  const match = VERSION_PATTERN.exec(value);

  if (!match) return null;

  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isAppVersion(value: string): boolean {
  return parseAppVersion(value) !== null;
}

/**
 * Compares two release versions numerically, so `1.10.0` is newer than `1.9.0`.
 * Returns a negative number when `a` is older, `0` when equal, and a positive
 * number when `a` is newer; `null` when either side is not a release version.
 */
export function compareAppVersions(a: string, b: string): number | null {
  const left = parseAppVersion(a);
  const right = parseAppVersion(b);

  if (!left || !right) return null;

  for (let index = 0; index < 3; index++) {
    const difference = left[index]! - right[index]!;

    if (difference !== 0) return Math.sign(difference);
  }

  return 0;
}

/** Whether a newer release than `appVersion` exists. Unknown versions mean no. */
export function isOlderAppVersion(appVersion: string, latestVersion: string | null): boolean {
  if (latestVersion === null) return false;

  const comparison = compareAppVersions(appVersion, latestVersion);

  return comparison !== null && comparison < 0;
}

/**
 * Whether this client must update before it can be used: its version is at or
 * below the operator's limit and a newer version actually reaches it (see
 * `UpdateAction`). Missing or malformed values fail open.
 */
export function isUpdateRequired({
  appVersion,
  forceUpdateUpToVersion,
  hasUpdate,
}: {
  appVersion: string;
  forceUpdateUpToVersion: string | null;
  hasUpdate: boolean;
}): boolean {
  if (!hasUpdate || forceUpdateUpToVersion === null) return false;

  const comparison = compareAppVersions(appVersion, forceUpdateUpToVersion);

  return comparison !== null && comparison <= 0;
}
