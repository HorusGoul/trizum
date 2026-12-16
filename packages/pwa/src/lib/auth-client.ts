import { z } from "zod";
import type { AppleSignInPlugin } from "@capawesome/capacitor-apple-sign-in";
import { getFailureMessage } from "./failureMessage.ts";
import { Capacitor } from "@capacitor/core";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { useSyncExternalStore } from "react";
import { fetchAuth, rememberedSession } from "./authSession.ts";
import { isRememberedSessionSignedOut } from "./rememberedAuthSession.ts";
import { AUTH_PROVIDER_CONFIG } from "./authConfig";
import { getAuthBaseURL } from "./authBaseUrl";
import {
  clearNativeAuthToken,
  fetchWithNativeAuth,
  getNativeAuthHeaders,
  setNativeAuthToken,
} from "./nativeAuthSession";

const AUTH_SESSION_REFETCH_INTERVAL_SECONDS = 60 * 60;

export interface LinkedAuthAccount {
  accountId: string;
  createdAt: string | Date;
  id: string;
  providerId: string;
  scopes?: string[];
  updatedAt: string | Date;
  userId: string;
}

export type SocialAuthProvider = "apple" | "google";

interface NativeSocialIdToken {
  accessToken?: string;
  nonce?: string;
  scopes?: string[];
  token: string;
  user?: {
    email?: string;
  };
}

export const authClient = createAuthClient({
  baseURL: getAuthBaseURL(),
  fetchOptions: {
    credentials: "include",
    customFetchImpl: fetchAuth,
    onRequest(context) {
      return {
        ...context,
        headers: getNativeAuthHeaders(context.headers),
      };
    },
  },
  plugins: [magicLinkClient()],
  sessionOptions: {
    refetchInterval: AUTH_SESSION_REFETCH_INTERVAL_SECONDS,
    refetchOnWindowFocus: true,
    refetchWhenOffline: false,
  },
});

type AuthSession = ReturnType<typeof authClient.useSession>;

export type AuthSessionUser = NonNullable<NonNullable<AuthSession["data"]>["user"]>;

/** Keeps the last confirmed account available while network authentication is unavailable. */
export function useAppSession() {
  const session = authClient.useSession();

  const remembered = useSyncExternalStore(
    rememberedSession.subscribe,
    rememberedSession.getSnapshot,
  );

  const offline = remembered.isOffline;

  return {
    ...session,
    data: remembered.user ? { user: remembered.user } : null,
    error: remembered.user && offline ? null : remembered.error,
    isPending: !remembered.user && !remembered.isResolved && !offline && session.isPending,
    isOffline: offline,
    /** The account check finished and found nobody; false while it or a sign-in is pending, offline, or failed. */
    isSignedOut: isRememberedSessionSignedOut(remembered),
  };
}

/**
 * Whether the account check has finished and found nobody signed in. False while it is
 * still pending or could not be made.
 */
export function isKnownSignedOut() {
  const remembered = rememberedSession.getSnapshot();

  return !remembered.user && remembered.isResolved && !remembered.error;
}

if (typeof window !== "undefined") {
  window.addEventListener("offline", rememberedSession.connectivityChanged);
  window.addEventListener("storage", (event) => {
    // Clearing the identity in another tab also invalidates our in-flight session reads.
    // A new identity may revalidate; a sign-out must not revive an old cookie mid-request.
    if (rememberedSession.storageChanged(event.key, event.newValue) && navigator.onLine) {
      void authClient.getSession({ query: { disableCookieCache: true } });
    }
  });
  window.addEventListener("online", () => {
    rememberedSession.connectivityChanged();
    void authClient.getSession({ query: { disableCookieCache: true } });
  });
}

export { getAuthBaseURL } from "./authBaseUrl";

export function getAuthSettingsCallbackURL(searchParams?: Record<string, string | undefined>) {
  const url = new URL(
    "/settings/cloud-sync",
    Capacitor.isNativePlatform() ? getAuthBaseURL() : window.location.origin,
  );

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (value) {
      url.searchParams.set(key, value);
    }
  }

  if (Capacitor.isNativePlatform()) {
    return url.toString();
  }

  return `${url.pathname}${url.search}`;
}

export function getAuthResetPasswordCallbackURL() {
  if (Capacitor.isNativePlatform()) {
    return new URL("/reset-password", getAuthBaseURL()).toString();
  }

  return "/reset-password";
}

export async function fetchLinkedAuthAccounts() {
  const response = await fetchWithNativeAuth(getAuthEndpointURL("/list-accounts"));

  if (!response.ok) {
    throw new Error(await getAuthErrorMessage(response, "Could not load sign-in methods."));
  }

  // SAFETY: Better Auth's first-party list-accounts endpoint owns this response contract.
  return (await response.json()) as LinkedAuthAccount[];
}

type AppleAuthorization = Pick<AppleSignInPlugin, "initialize" | "signIn">;

export async function signInWithSocialAuthAccount(
  provider: SocialAuthProvider,
  returnTo?: string,
  apple?: AppleAuthorization,
) {
  if (Capacitor.isNativePlatform()) {
    const pendingSignIn = rememberedSession.startSignIn();

    try {
      const idToken = await getNativeSocialIdToken(provider, apple);

      return await authClient.signIn.social({
        idToken,
        provider,
      });
    } catch (error) {
      pendingSignIn.cancel();
      throw error;
    }
  }

  return authClient.signIn.social({
    callbackURL: getAuthSettingsCallbackURL({ auth: "success", returnTo }),
    errorCallbackURL: getAuthSettingsCallbackURL({ returnTo }),
    provider,
  });
}

export async function linkSocialAuthAccount(provider: SocialAuthProvider) {
  if (Capacitor.isNativePlatform()) {
    const idToken = await getNativeSocialIdToken(provider);

    return linkSocialAuthAccountWithIdToken(provider, idToken);
  }

  const response = await fetch(getAuthEndpointURL("/link-social"), {
    body: JSON.stringify({
      callbackURL: getAuthSettingsCallbackURL(),
      disableRedirect: true,
      errorCallbackURL: getAuthSettingsCallbackURL(),
      provider,
    }),
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await getAuthErrorMessage(response, "Could not connect sign-in method."));
  }

  // SAFETY: Better Auth's first-party link endpoint owns this redirect/status response contract.
  return (await response.json()) as {
    redirect: boolean;
    status?: boolean;
    url?: string;
  };
}

async function linkSocialAuthAccountWithIdToken(
  provider: SocialAuthProvider,
  idToken: NativeSocialIdToken,
) {
  const response = await fetchWithNativeAuth(getAuthEndpointURL("/link-social"), {
    body: JSON.stringify({
      idToken,
      provider,
    }),
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await getAuthErrorMessage(response, "Could not connect sign-in method."));
  }

  // SAFETY: Better Auth's first-party social-sign-in endpoint owns this redirect/status response contract.
  return (await response.json()) as {
    redirect: boolean;
    status?: boolean;
    url?: string;
  };
}

async function getNativeSocialIdToken(
  provider: SocialAuthProvider,
  apple?: AppleAuthorization,
): Promise<NativeSocialIdToken> {
  switch (provider) {
    case "apple":
      return getNativeAppleIdToken(apple);
    case "google":
      return getNativeGoogleIdToken();
  }
}

async function getNativeGoogleIdToken(): Promise<NativeSocialIdToken> {
  const { GoogleSignIn } = await import("@capawesome/capacitor-google-sign-in");

  // The Capawesome plugin requires the web client ID on Android and iOS.
  // Platform-specific IDs are accepted by the Worker when verifying ID tokens.
  const result = await GoogleSignIn.initialize({
    clientId: AUTH_PROVIDER_CONFIG.google.webClientId,
  }).then(() => GoogleSignIn.signIn());

  return {
    accessToken: result.accessToken ?? undefined,
    token: result.idToken,
  };
}

async function getNativeAppleIdToken(apple?: AppleAuthorization): Promise<NativeSocialIdToken> {
  const { AppleSignIn: nativeAppleSignIn, SignInScope } =
    await import("@capawesome/capacitor-apple-sign-in");

  const AppleSignIn = apple ?? nativeAppleSignIn;
  const nonce = crypto.randomUUID();

  if (Capacitor.getPlatform() !== "ios") {
    await AppleSignIn.initialize({
      clientId: AUTH_PROVIDER_CONFIG.apple.serviceId,
    });
  }

  const result = await AppleSignIn.signIn({
    nonce,
    redirectUrl: getAuthEndpointURL("/callback/apple"),
    scopes: [SignInScope.Email],
  });

  return {
    nonce,
    token: result.idToken,
    user: {
      email: result.email ?? undefined,
    },
  };
}

export async function requestPasswordResetEmail(email: string) {
  const response = await fetchWithNativeAuth(getAuthEndpointURL("/request-password-reset"), {
    body: JSON.stringify({
      email,
      redirectTo: getAuthResetPasswordCallbackURL(),
    }),
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await getAuthErrorMessage(response, "Could not send password email."));
  }
}

export async function requestMagicLinkEmail({
  email,
  name,
  returnTo,
}: {
  email: string;
  name: string;
  returnTo?: string;
}) {
  const result = await authClient.signIn.magicLink({
    callbackURL: getAuthSettingsCallbackURL({ auth: "success", returnTo }),
    email,
    errorCallbackURL: getAuthSettingsCallbackURL({ returnTo }),
    name,
    newUserCallbackURL: getAuthSettingsCallbackURL({ auth: "success", returnTo }),
  });

  if (result.error) {
    throw new Error(result.error.message ?? "Could not send magic link.");
  }
}

const invalidTokenResponse = z.object({ code: z.literal("INVALID_TOKEN") });

export async function resetPasswordWithToken({
  newPassword,
  token,
}: {
  newPassword: string;
  token: string;
}): Promise<"success" | "invalid-token"> {
  const response = await fetchWithNativeAuth(getAuthEndpointURL("/reset-password"), {
    body: JSON.stringify({
      newPassword,
      token,
    }),
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (response.ok) return "success";

  const body: unknown = await response.json().catch(() => null);

  if (invalidTokenResponse.safeParse(body).success) {
    return "invalid-token";
  }

  throw new Error(getFailureMessage(body) ?? "Could not reset password.");
}

export async function deleteAuthUserAccount() {
  const response = await fetchAuth(getAuthEndpointURL("/delete-user"), {
    body: JSON.stringify({
      callbackURL: getAuthSettingsCallbackURL(),
    }),
    credentials: "include",
    headers: getNativeAuthHeaders({ "Content-Type": "application/json" }),
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await getAuthErrorMessage(response, "Could not delete account."));
  }

  clearNativeAuthToken();
}

function getAuthEndpointURL(path: string) {
  return new URL(`/api/auth${path}`, getAuthBaseURL()).toString();
}

export { getAuthResultUser, getAuthRedirectUrl } from "./authResponse.ts";

async function getAuthErrorMessage(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);

  return getFailureMessage(body) ?? fallback;
}
