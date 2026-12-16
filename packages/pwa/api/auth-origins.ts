const WORKERS_DEV_HOST_PATTERN = "*.horusdev.workers.dev";

const DEFAULT_ALLOWED_HOSTS = [
  "trizum.app",
  WORKERS_DEV_HOST_PATTERN,
  "localhost:5173",
  "localhost:8787",
  "127.0.0.1:5173",
  "127.0.0.1:8787",
] as const;

const DEFAULT_TRUSTED_ORIGINS = [
  "https://trizum.app",
  `https://${WORKERS_DEV_HOST_PATTERN}`,
  "capacitor://localhost",
  "ionic://localhost",
  "https://localhost",
  "http://localhost",
  "http://localhost:5173",
  "http://localhost:8787",
] as const;

interface AuthOriginEnv {
  BETTER_AUTH_ALLOWED_HOSTS?: string;
  BETTER_AUTH_TRUSTED_ORIGINS?: string;
}

// Allow only the current local server. A different worktree can be a
// separate origin even when both share one Portless proxy.
function localServer(url?: URL) {
  if (url && (url.protocol === "http:" || url.protocol === "https:") && isLocalhost(url.hostname))
    return url;
}

export function getAllowedHosts(env: AuthOriginEnv, requestUrl?: URL) {
  const hosts = [...DEFAULT_ALLOWED_HOSTS, ...splitList(env.BETTER_AUTH_ALLOWED_HOSTS)];
  const local = localServer(requestUrl);

  if (local && !hosts.includes(local.host)) hosts.push(local.host);

  return hosts;
}

export function getTrustedOrigins(env: AuthOriginEnv, requestUrl?: URL) {
  const local = localServer(requestUrl);

  return [
    ...new Set([
      ...DEFAULT_TRUSTED_ORIGINS,
      ...getAllowedHosts(env).flatMap(getTrustedOriginsForAllowedHost),
      ...splitList(env.BETTER_AUTH_TRUSTED_ORIGINS),
      ...(local ? [local.origin] : []),
    ]),
  ];
}

export function isTrustedOrigin(origin: string, env: AuthOriginEnv, requestUrl?: URL) {
  return getTrustedOrigins(env, requestUrl).some((trustedOrigin) =>
    matchesPattern(origin, trustedOrigin),
  );
}

export function splitList(value: string | undefined) {
  return (
    value
      ?.split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0) ?? []
  );
}

export function isLocalhost(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function getTrustedOriginsForAllowedHost(host: string) {
  if (host.includes("://")) {
    return [host];
  }

  const hostname = host.split(":")[0];
  const isLocalAllowedHost = hostname ? isLocalhost(hostname) : false;

  return [`${isLocalAllowedHost ? "http" : "https"}://${host}`];
}

function matchesPattern(value: string, pattern: string) {
  if (value === pattern) {
    return true;
  }

  if (!pattern.includes("*")) {
    return false;
  }

  const escapedPattern = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&").replace(/\*/g, ".*");

  return new RegExp(`^${escapedPattern}$`).test(value);
}
