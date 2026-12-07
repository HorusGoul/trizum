type OsVersion = readonly [major: number, minor: number, patch: number];

const OS_VERSION_PATTERN = /^(\d{1,4})(?:\.(\d{1,4}))?(?:\.(\d{1,4}))?$/;

// WKWebView reports the system version as "CPU iPhone OS 17_4 like Mac OS X"
// ("CPU OS" on iPad in mobile mode).
const USER_AGENT_PATTERN =
  /\bCPU (?:iPhone )?OS (\d{1,4})_(\d{1,4})(?:_(\d{1,4}))? like Mac OS X\b/;

/**
 * Since iOS 26, WebKit freezes the reported version at 18.6, so a user agent
 * at or above it only gives a lower bound for the real version.
 */
const FROZEN_USER_AGENT_VERSION: OsVersion = [18, 6, 0];

/** Parses an App Store `minimumOsVersion` such as `15.0` or `16.4.1`. */
export function parseOsVersion(value: string): OsVersion | null {
  const match = OS_VERSION_PATTERN.exec(value);

  if (!match) return null;

  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

/** Reads the iOS version from a WebView user agent; `null` when it reports none. */
export function readIosVersionFromUserAgent(userAgent: string): OsVersion | null {
  const match = USER_AGENT_PATTERN.exec(userAgent);

  if (!match) return null;

  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

function compareOsVersions(a: OsVersion, b: OsVersion): number {
  for (let index = 0; index < 3; index++) {
    const difference = a[index]! - b[index]!;

    if (difference !== 0) return Math.sign(difference);
  }

  return 0;
}

/**
 * Whether this device's iOS is too old for an App Store version that needs
 * `minimumOsVersion`. Returns `null` when that can't be known: a missing or
 * malformed minimum, no version in the user agent (iPadOS desktop mode), or a
 * frozen user agent that may hide a newer system.
 */
export function isBelowMinimumIosVersion(
  minimumOsVersion: string | undefined,
  userAgent: string,
): boolean | null {
  const minimum = minimumOsVersion === undefined ? null : parseOsVersion(minimumOsVersion);
  const device = readIosVersionFromUserAgent(userAgent);

  if (!minimum || !device) return null;

  if (compareOsVersions(device, minimum) >= 0) return false;

  if (compareOsVersions(device, FROZEN_USER_AGENT_VERSION) >= 0) return null;

  return true;
}
