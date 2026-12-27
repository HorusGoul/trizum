import { appStorage, preferences } from "#src/lib/storage.ts";
import { Capacitor } from "@capacitor/core";
import { createRememberedAuthSession } from "./rememberedAuthSession";
import {
  clearNativeAuthToken,
  getNativeAuthToken,
  subscribeNativeAuthTokenClear,
  setNativeAuthToken,
  setNativeAuthTokenFromResponse,
} from "./nativeAuthSession";

export const rememberedSession = createRememberedAuthSession({
  storage: () => preferences,
  credentialState() {
    if (!Capacitor.isNativePlatform() || getNativeAuthToken()) return "available";

    return appStorage?.isSessionUnavailable() ? "unavailable" : "missing";
  },
  isOnline: () => typeof navigator === "undefined" || navigator.onLine,
  fetch: (...args) => fetch(...args),
  clearToken: clearNativeAuthToken,
  captureToken(response, token) {
    setNativeAuthTokenFromResponse(response);

    if (!response.headers.has("set-auth-token")) {
      if (token) setNativeAuthToken(token);
    }
  },
});

subscribeNativeAuthTokenClear(rememberedSession.clear);

export const fetchAuth = rememberedSession.fetch;
