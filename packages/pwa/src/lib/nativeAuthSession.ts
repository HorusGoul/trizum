import { NATIVE_AUTH_TOKEN_STORAGE_KEY, preferences } from "#src/lib/storage.ts";
import { Capacitor } from "@capacitor/core";

const AUTH_TOKEN_RESPONSE_HEADER = "set-auth-token";
const tokenClearListeners = new Set<() => void>();
let tokenRevision = 0;

export function subscribeNativeAuthTokenClear(listener: () => void) {
  tokenClearListeners.add(listener);

  return () => tokenClearListeners.delete(listener);
}

export function getNativeAuthToken() {
  if (!Capacitor.isNativePlatform()) {
    return undefined;
  }

  try {
    return preferences.getItem(NATIVE_AUTH_TOKEN_STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function setNativeAuthToken(token: string | undefined) {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  tokenRevision += 1;

  if (!token) {
    for (const listener of tokenClearListeners) listener();
  }

  try {
    if (token) {
      preferences.setItem(NATIVE_AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      preferences.removeItem(NATIVE_AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // localStorage can be unavailable in restricted browser contexts.
  }
}

export function clearNativeAuthToken() {
  setNativeAuthToken(undefined);
}

export function getNativeAuthHeaders(headers?: HeadersInit) {
  const resolvedHeaders = new Headers(headers);
  const token = getNativeAuthToken();

  if (token && !resolvedHeaders.has("authorization")) {
    resolvedHeaders.set("authorization", `Bearer ${token}`);
  }

  return resolvedHeaders;
}

export function setNativeAuthTokenFromResponse(response: Response) {
  const token = response.headers.get(AUTH_TOKEN_RESPONSE_HEADER);

  if (token) {
    setNativeAuthToken(token);
  }
}

export async function fetchWithNativeAuth(input: RequestInfo | URL, init?: RequestInit) {
  const requestRevision = tokenRevision;

  const response = await fetch(input, {
    ...init,
    credentials: init?.credentials ?? "include",
    headers: getNativeAuthHeaders(init?.headers),
  });

  if (requestRevision === tokenRevision) {
    setNativeAuthTokenFromResponse(response);
  }

  return response;
}
