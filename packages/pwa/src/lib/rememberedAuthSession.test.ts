import { describe, expect, test, vi } from "vite-plus/test";
import { getFeatureFlagsSession } from "./featureFlags/featureFlagsState";
import { createRememberedAuthSession, isRememberedSessionSignedOut } from "./rememberedAuthSession";

const alice = { id: "alice", email: "alice@example.com", name: "Alice", emailVerified: true };
const bob = { id: "bob", email: "bob@example.com", name: "Bob", emailVerified: true };

function setup({ storageUnavailable = false } = {}) {
  const values = new Map<string, string>();

  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };

  let online = true;
  let credential: "available" | "missing" | "unavailable" = "available";
  const fetchMock = vi.fn<typeof fetch>();
  const clearToken = vi.fn<() => void>();
  const captureToken = vi.fn<(response: Response, token?: string) => void>();

  const createSession = () =>
    createRememberedAuthSession({
      storage: () => {
        if (storageUnavailable) throw new Error("Denied");

        return storage;
      },
      fetch: fetchMock,
      clearToken,
      captureToken,
      isOnline: () => online,
      credentialState: () => credential,
    });

  const session = createSession();
  const request = (path = "get-session") => session.fetch(`https://trizum.app/api/auth/${path}`);

  return {
    session,
    createSession,
    values,
    fetchMock,
    request,
    clearToken,
    captureToken,
    setOnline: (value: boolean) => {
      online = value;
      session.connectivityChanged();
    },
    removeNativeToken: () => {
      credential = "missing";
    },
    lockCredentials: () => {
      credential = "unavailable";
    },
    async signIn() {
      fetchMock.mockResolvedValueOnce(
        Response.json({ user: alice, session: { token: "private-token" } }),
      );
      await request();
    },
  };
}

function deferredResponse() {
  let resolve!: (response: Response) => void;

  const promise = new Promise<Response>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe("remembered account continuity", () => {
  test("restores a minimal public account on a cold offline start without persisting session tokens", async () => {
    const app = setup();
    await app.signIn();
    app.setOnline(false);
    const coldStart = app.createSession();
    expect(coldStart.getSnapshot()).toMatchObject({ user: alice, isOffline: true });
    expect([...app.values.values()].join()).not.toContain("private-token");
    expect([...app.values.values()].join()).not.toContain('"session"');
  });

  test("keeps the last account offline while its credential is inaccessible", async () => {
    const app = setup();
    await app.signIn();
    app.lockCredentials();
    const coldStart = app.createSession();
    expect(coldStart.getSnapshot()).toMatchObject({ user: alice, isOffline: true });
    app.fetchMock.mockClear();
    await expect(coldStart.fetch("https://trizum.app/api/auth/get-session")).rejects.toThrow(
      "Protected session unavailable",
    );
    expect(app.fetchMock).not.toHaveBeenCalled();
    expect(isRememberedSessionSignedOut(coldStart.getSnapshot())).toBe(false);
    expect(app.createSession().getSnapshot().user).toMatchObject(alice);
    coldStart.clear();
    expect(app.createSession().getSnapshot().user).toBeNull();
  });

  test("does not restore a native identity after its bearer token is removed", async () => {
    const app = setup();
    await app.signIn();
    app.removeNativeToken();
    expect(app.createSession().getSnapshot().user).toBeNull();
    expect(app.values.size).toBe(0);
  });

  test("retains the same account on network failure and refreshes it after reconnecting", async () => {
    const app = setup();
    await app.signIn();
    app.fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(app.request()).rejects.toThrow("Failed to fetch");
    expect(app.session.getSnapshot()).toMatchObject({ user: alice, isOffline: true });
    app.fetchMock.mockResolvedValueOnce(
      Response.json({ user: { ...alice, name: "Alice updated" } }),
    );
    await app.request();
    expect(app.session.getSnapshot()).toMatchObject({
      user: { name: "Alice updated" },
      isOffline: false,
      error: null,
    });
  });

  test.each([401, 403])(
    "confirmed HTTP %i clears the remembered account even after a network failure",
    async (status) => {
      const app = setup();
      await app.signIn();
      app.fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      await app.request();
      expect(app.session.getSnapshot()).toMatchObject({
        user: null,
        error: null,
        isResolved: true,
      });
      expect(app.createSession().getSnapshot().user).toBeNull();
      app.fetchMock.mockResolvedValueOnce(Response.json({ user: bob }));
      await app.request();
      expect(app.session.getSnapshot().user).toMatchObject(bob);
    },
  );

  test("a successful null session clears cached identity", async () => {
    const app = setup();
    await app.signIn();
    app.fetchMock.mockResolvedValueOnce(Response.json(null));
    await app.request();
    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.values.size).toBe(0);
  });

  test("a server failure is not classified as offline and does not delete remembered identity", async () => {
    const app = setup();
    await app.signIn();
    app.fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await app.request();
    expect(app.session.getSnapshot()).toMatchObject({ user: alice, isOffline: false });
    expect(app.session.getSnapshot().error).toBeInstanceOf(Error);
  });

  test("sign-out clears identity immediately even when offline, and ignores an old session response", async () => {
    const app = setup();
    await app.signIn();
    const pending = deferredResponse();
    app.fetchMock.mockReturnValueOnce(pending.promise);
    const oldSession = app.request();
    app.fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(app.request("sign-out")).rejects.toThrow("Failed to fetch");
    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.clearToken).toHaveBeenCalledOnce();
    pending.resolve(Response.json({ user: alice }));
    await oldSession;
    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.createSession().getSnapshot().user).toBeNull();
    expect(app.captureToken).toHaveBeenCalledTimes(1);
  });

  test("sign-out during response decoding cannot restore identity or capture an old token", async () => {
    const app = setup();
    await app.signIn();
    const response = Response.json({ user: alice });
    let resolveBody!: (value: { user: typeof alice }) => void;

    const body = new Promise<{ user: typeof alice }>((resolve) => {
      resolveBody = resolve;
    });

    const decoding = vi.spyOn(response, "json").mockReturnValue(body);
    vi.spyOn(response, "clone").mockReturnValue(response);
    app.fetchMock.mockResolvedValueOnce(response);
    const reading = app.request();
    await vi.waitFor(() => expect(decoding).toHaveBeenCalledOnce());

    app.fetchMock.mockResolvedValueOnce(Response.json({ success: true }));
    await app.request("sign-out");
    resolveBody({ user: alice });
    await reading;

    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.captureToken).toHaveBeenCalledTimes(1);
  });

  test("does not resurrect a signed-out account from a later refetch", async () => {
    const app = setup();
    await app.signIn();
    app.fetchMock.mockResolvedValueOnce(Response.json({ success: true }));
    await app.request("sign-out");
    app.fetchMock.mockResolvedValueOnce(Response.json({ user: alice }));
    await app.request();
    expect(app.session.getSnapshot().user).toBeNull();
  });

  test("beginning an account switch immediately removes old identity, then persists only the new account", async () => {
    const app = setup();
    await app.signIn();
    const oldResponse = deferredResponse();
    app.fetchMock.mockReturnValueOnce(oldResponse.promise);
    const oldRequest = app.request();
    const signInResponse = deferredResponse();
    app.fetchMock.mockReturnValueOnce(signInResponse.promise);
    const signingIn = app.request("sign-in/email");
    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.values.size).toBe(0);
    signInResponse.resolve(Response.json({ user: bob }));
    await signingIn;
    oldResponse.resolve(Response.json({ user: alice }));
    await oldRequest;
    expect(app.session.getSnapshot().user).toMatchObject(bob);
    expect(app.createSession().getSnapshot().user).toMatchObject(bob);
  });

  test("an in-flight sign-in is not a confirmed sign-out, so flags keep waiting for it", async () => {
    const app = setup();
    await app.signIn();

    const flagsSession = () => {
      const state = app.session.getSnapshot();

      return getFeatureFlagsSession({
        data: state.user ? { user: state.user } : null,
        isSignedOut: isRememberedSessionSignedOut(state),
      });
    };

    const signInResponse = deferredResponse();
    app.fetchMock.mockReturnValueOnce(signInResponse.promise);
    const signingIn = app.request("sign-in/email");

    expect(app.session.getSnapshot().user).toBeNull();
    expect(flagsSession()).toEqual({ userId: undefined, sessionPending: true });

    signInResponse.resolve(Response.json({ user: bob }));
    await signingIn;
    expect(flagsSession()).toEqual({ userId: "bob", sessionPending: false });

    // A sign-in that fails leaves nobody signed in, which flags can then evaluate for.
    app.fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await app.request("sign-in/email");
    expect(flagsSession()).toEqual({ userId: undefined, sessionPending: false });

    // So does an explicit sign-out, even before its request answers.
    app.fetchMock.mockResolvedValueOnce(Response.json({ user: alice }));
    await app.request("sign-in/email");
    expect(flagsSession()).toEqual({ userId: "alice", sessionPending: false });
    const signOutResponse = deferredResponse();
    app.fetchMock.mockReturnValueOnce(signOutResponse.promise);
    const signingOut = app.request("sign-out");
    expect(flagsSession()).toEqual({ userId: undefined, sessionPending: false });
    signOutResponse.resolve(Response.json({ success: true }));
    await signingOut;
  });

  test("clearing the native token during sign-in does not end the sign-in", async () => {
    const app = setup();
    await app.signIn();
    // In the app, clearing the native token notifies `clear`, as `authSession.ts` subscribes it.
    app.clearToken.mockImplementation(() => app.session.clear());

    const states: boolean[] = [];

    const unsubscribe = app.session.subscribe(() => {
      states.push(app.session.getSnapshot().isSigningIn);
    });

    const flagsSession = () => {
      const state = app.session.getSnapshot();

      return getFeatureFlagsSession({
        data: state.user ? { user: state.user } : null,
        isSignedOut: isRememberedSessionSignedOut(state),
      });
    };

    const signInResponse = deferredResponse();
    app.fetchMock.mockReturnValueOnce(signInResponse.promise);
    const signingIn = app.request("sign-in/email");

    expect(app.clearToken).toHaveBeenCalledOnce();
    expect(app.session.getSnapshot().isSigningIn).toBe(true);
    expect(isRememberedSessionSignedOut(app.session.getSnapshot())).toBe(false);
    expect(flagsSession()).toEqual({ userId: undefined, sessionPending: true });
    // No subscriber ever saw the sign-in end before its request answered.
    expect(states).toEqual([true]);

    signInResponse.resolve(Response.json({ user: bob }));
    await signingIn;
    expect(flagsSession()).toEqual({ userId: "bob", sessionPending: false });

    // A failed sign-in still ends it, leaving nobody signed in.
    app.fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    const failing = app.request("sign-in/email");
    expect(flagsSession()).toEqual({ userId: undefined, sessionPending: true });
    await failing;
    expect(flagsSession()).toEqual({ userId: undefined, sessionPending: false });

    // Outside a sign-in, a native token clear still signs out.
    await app.signIn();
    app.session.clear();
    expect(isRememberedSessionSignedOut(app.session.getSnapshot())).toBe(true);
    unsubscribe();
  });

  test("failed account switching cannot restore the previous cached account", async () => {
    const app = setup();
    await app.signIn();
    app.fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await app.request("sign-in/email");
    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.createSession().getSnapshot().user).toBeNull();
  });

  test("older session responses cannot replace a newer confirmed session", async () => {
    const app = setup();
    await app.signIn();
    const older = deferredResponse();
    app.fetchMock.mockReturnValueOnce(older.promise);
    const olderRequest = app.request();
    app.fetchMock.mockResolvedValueOnce(Response.json(null));
    await app.request();
    older.resolve(Response.json({ user: alice }));
    await olderRequest;
    expect(app.session.getSnapshot().user).toBeNull();
  });

  test("successful account deletion removes the remembered account", async () => {
    const app = setup();
    await app.signIn();
    app.fetchMock.mockResolvedValueOnce(Response.json({ success: true }));
    await app.request("delete-user");
    expect(app.session.getSnapshot().user).toBeNull();
    expect(app.createSession().getSnapshot().user).toBeNull();
    expect(app.clearToken).toHaveBeenCalledOnce();
  });

  test("restricted storage does not prevent in-memory offline continuity", async () => {
    const app = setup({ storageUnavailable: true });
    await app.signIn();
    app.fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(app.request()).rejects.toThrow("Failed to fetch");
    expect(app.session.getSnapshot()).toMatchObject({ user: alice, isOffline: true });
  });
});

describe("external sign-in completion and invalid responses", () => {
  test.each(["sign-in/magic-link", "sign-in/social"])(
    "allows a confirmed session after %s completes externally",
    async (path) => {
      const app = setup();
      app.fetchMock.mockResolvedValueOnce(Response.json({ status: true, redirect: true }));
      await app.request(path);
      app.fetchMock.mockResolvedValueOnce(Response.json({ user: alice }));
      await app.request();
      expect(app.session.getSnapshot().user).toMatchObject(alice);
    },
  );

  test.each([{}, { user: { email: "incomplete@example.com" } }])(
    "does not revoke identity on malformed success body %j",
    async (body) => {
      const app = setup();
      await app.signIn();
      app.fetchMock.mockResolvedValueOnce(Response.json(body));
      await app.request();
      expect(app.session.getSnapshot().user).toMatchObject(alice);
      expect(app.session.getSnapshot().error).toBeInstanceOf(Error);
    },
  );

  test("first offline launch with no previous account reports unavailable", () => {
    const app = setup();
    app.setOnline(false);
    const coldStart = app.createSession().getSnapshot();
    expect(coldStart.user).toBeNull();
    expect(coldStart.isOffline).toBe(true);
    expect(coldStart.error).toBeInstanceOf(Error);
  });
});

describe("account changes in other browser tabs", () => {
  test("another tab signing out invalidates the in-memory identity and pending reads", async () => {
    const app = setup();
    await app.signIn();
    const storageKey = [...app.values.keys()][0]!;
    const oldResponse = deferredResponse();
    app.fetchMock.mockReturnValueOnce(oldResponse.promise);
    const request = app.request();
    app.session.storageChanged(storageKey, null);
    oldResponse.resolve(Response.json({ user: alice }));
    await request;
    expect(app.session.getSnapshot().user).toBeNull();
    // A logout request may still be clearing the shared cookie in the other tab.
    app.fetchMock.mockResolvedValueOnce(Response.json({ user: alice }));
    await app.request();
    expect(app.session.getSnapshot().user).toBeNull();
  });

  test("another tab signing in replaces the remembered display account and permits revalidation", async () => {
    const app = setup();
    await app.signIn();
    const storageKey = [...app.values.keys()][0]!;
    expect(app.session.storageChanged(storageKey, JSON.stringify(bob))).toBe(true);
    expect(app.session.getSnapshot().user).toMatchObject(bob);
    app.fetchMock.mockResolvedValueOnce(Response.json(null));
    await app.request();
    expect(app.session.getSnapshot().user).toBeNull();
  });

  test("unrelated storage changes leave the remembered account intact", async () => {
    const app = setup();
    await app.signIn();
    app.session.storageChanged("other-setting", null);
    expect(app.session.getSnapshot().user).toMatchObject(alice);
  });
});
