import { getAuthResultToken, readRememberedAuthUser as readUser } from "./authResponse.ts";
import type { AuthSessionUser } from "./auth-client";
import { REMEMBERED_ACCOUNT_KEY as STORAGE_KEY } from "./storage.ts";

type AccountStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface RememberedSessionState {
  user: AuthSessionUser | null;
  error: Error | null;
  isOffline: boolean;
  isResolved: boolean;
  /**
   * A sign-in request cleared the previous account and hasn't answered yet, so
   * nobody is known to be signed in, but nobody is known to be signed out either.
   */
  isSigningIn: boolean;
}

/**
 * Whether the account check finished and found nobody signed in. False while it
 * is pending, skipped because the device is offline, failed, or a sign-in
 * request is still in flight.
 */
export function isRememberedSessionSignedOut(state: RememberedSessionState) {
  return !state.user && state.isResolved && !state.error && !state.isSigningIn;
}

/** Owns auth fetches and a remembered display identity, never server authorization. */
export function createRememberedAuthSession({
  storage,
  credentialState = () => "available",
  isOnline = () => true,
  fetch: fetchRequest,
  clearToken,
  captureToken,
}: {
  storage: () => AccountStorage | undefined;
  credentialState?: () => "available" | "missing" | "unavailable";
  isOnline?: () => boolean;
  fetch: typeof fetch;
  clearToken: () => void;
  captureToken: (response: Response, token?: string) => void;
}) {
  const listeners = new Set<() => void>();
  let nextRequestId = 0;
  // Applying a response rejects older reads; invalidation also rejects every pending request.
  let oldestAcceptedRequestId = 0;
  // Explicit sign-out blocks even fresh reads until sign-in succeeds. A server null/401/403
  // only clears the identity, allowing subsequent reads to discover a valid session.
  let sessionReadsBlocked = false;
  // A sign-in clears the previous token, and on native that notifies `clear` back; it must not end the sign-in.
  let clearingTokenForSignIn = false;

  const offline = !isOnline() || credentialState() === "unavailable";

  let state: RememberedSessionState = {
    user: restoreUser(),
    error: offline ? new Error("Session unavailable") : null,
    isOffline: offline,
    isResolved: false,
    isSigningIn: false,
  };

  function restoreUser() {
    try {
      if (credentialState() === "missing") {
        storage()?.removeItem(STORAGE_KEY);

        return null;
      }

      const stored = storage()?.getItem(STORAGE_KEY);

      return stored ? readUser(JSON.parse(stored)) : null;
    } catch {
      return null;
    }
  }

  function update(next: RememberedSessionState) {
    state = next;

    for (const listener of listeners) listener();
  }

  function persist(user: AuthSessionUser | null) {
    try {
      if (user) storage()?.setItem(STORAGE_KEY, JSON.stringify(user));
      else storage()?.removeItem(STORAGE_KEY);
    } catch {
      // Account continuity is best effort when device storage is unavailable.
    }
  }

  function invalidatePendingRequests() {
    oldestAcceptedRequestId = ++nextRequestId;
  }

  function isCurrent(requestId: number) {
    return requestId >= oldestAcceptedRequestId;
  }

  function confirmUser(user: AuthSessionUser | null, { isSigningIn = false } = {}) {
    persist(user);
    update({ user, error: null, isOffline: !isOnline(), isResolved: true, isSigningIn });
  }

  function clear() {
    if (clearingTokenForSignIn) return;

    invalidatePendingRequests();
    sessionReadsBlocked = true;
    confirmUser(null);
  }

  /** Clears the previous account, like `clear`, while a sign-in request decides the next one. */
  function beginSignIn() {
    invalidatePendingRequests();
    sessionReadsBlocked = true;
    confirmUser(null, { isSigningIn: true });
  }

  /**
   * Starts a sign-in flow before any HTTP request is issued (for example, while
   * a native Apple or Google account picker is open), clearing the prior token
   * without letting that token-clear listener mark the user as signed out.
   */
  function startSignIn() {
    beginSignIn();
    clearingTokenForSignIn = true;

    try {
      clearToken();
    } finally {
      clearingTokenForSignIn = false;
    }

    const requestId = ++nextRequestId;

    return {
      cancel: () => endSignIn(requestId),
    };
  }

  /** A sign-in request ended without confirming an account, so nobody is signed in. */
  function endSignIn(requestId: number) {
    if (isCurrent(requestId) && state.isSigningIn) update({ ...state, isSigningIn: false });
  }

  function recordFailure(requestId: number, status?: number) {
    if (!isCurrent(requestId) || sessionReadsBlocked) return;
    oldestAcceptedRequestId = requestId;

    if (status === 401 || status === 403) {
      confirmUser(null);

      return;
    }

    update({
      ...state,
      error: new Error(
        status ? `Session request failed (${status})` : "Session network unavailable",
      ),
      isOffline: status === undefined || !isOnline(),
      isResolved: true,
    });
  }

  const fetchAuth: typeof fetch = async (input, init) => {
    const operation = getAuthOperation(input);

    if (operation === "sign-in") {
      beginSignIn();
      clearingTokenForSignIn = true;

      try {
        clearToken();
      } finally {
        clearingTokenForSignIn = false;
      }
    } else if (operation === "sign-out") {
      clear();
      clearToken();
    }

    const requestId = ++nextRequestId;
    let response: Response;

    try {
      // An anonymous session check would erase the cached account while
      // its credential is unreadable. Explicit sign-in and sign-out still work.
      if (operation === "session" && credentialState() === "unavailable") {
        throw new TypeError("Protected session unavailable");
      }

      response = await fetchRequest(input, init);
    } catch (error) {
      if (operation === "session") recordFailure(requestId);

      if (operation === "sign-in") endSignIn(requestId);

      throw error;
    }

    if (!isCurrent(requestId)) return response;

    if (!response.ok) {
      if (operation === "session") recordFailure(requestId, response.status);

      if (operation === "sign-in") endSignIn(requestId);

      return response;
    }

    if (operation === "sign-out") return response;

    if (operation === "delete-account") {
      clear();
      clearToken();

      return response;
    }

    if (operation === "other") {
      captureToken(response);

      return response;
    }

    const body: unknown = await response
      .clone()
      .json()
      .catch(() => undefined);

    if (!isCurrent(requestId)) return response;

    if (operation === "session" && sessionReadsBlocked) return response;
    captureToken(response, getAuthResultToken(body));

    if (body === undefined) {
      // A malformed success body is not evidence that the user signed out.
      if (operation === "session") recordFailure(requestId, 502);

      if (operation === "sign-in") endSignIn(requestId);

      return response;
    }

    const user = readUser(body);

    if (operation === "sign-in" && !user) {
      // Magic-link requests and browser OAuth redirects finish authentication later.
      sessionReadsBlocked = false;
      endSignIn(requestId);

      return response;
    }

    if (body !== null && !user) {
      recordFailure(requestId, 502);

      if (operation === "sign-in") endSignIn(requestId);

      return response;
    }

    sessionReadsBlocked = false;
    oldestAcceptedRequestId = requestId;
    confirmUser(user);

    return response;
  };

  function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => listeners.delete(listener);
  }

  function connectivityChanged() {
    update({ ...state, isOffline: !isOnline() || state.isOffline });
  }

  function storageChanged(key: string | null, value: string | null) {
    if (key !== null && key !== STORAGE_KEY) return false;
    invalidatePendingRequests();
    let user: AuthSessionUser | null = null;

    try {
      user = value && credentialState() !== "missing" ? readUser(JSON.parse(value)) : null;
    } catch {
      // Invalid or removed data from another tab must not retain an old identity.
    }

    sessionReadsBlocked = !user;
    update({ user, error: null, isOffline: !isOnline(), isResolved: true, isSigningIn: false });

    return Boolean(user);
  }

  return {
    fetch: fetchAuth,
    subscribe,
    getSnapshot: () => state,
    clear,
    startSignIn,
    connectivityChanged,
    storageChanged,
  };
}

function getAuthOperation(input: RequestInfo | URL) {
  const { pathname } = new URL(input instanceof Request ? input.url : input.toString());

  if (pathname.endsWith("/get-session")) return "session";

  if (/\/(sign-in|sign-up)\//.test(pathname) || pathname.endsWith("/magic-link/verify")) {
    return "sign-in";
  }

  if (pathname.endsWith("/sign-out")) return "sign-out";

  if (pathname.endsWith("/delete-user")) return "delete-account";

  return "other";
}
