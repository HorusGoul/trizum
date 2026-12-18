// @vitest-environment jsdom

import type { AppState } from "@capacitor/app";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { I18nProvider } from "@lingui/react";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as pwa from "virtual:pwa-register/react";
import { FeatureFlagsBoundary } from "./FeatureFlagsProvider.tsx";
import {
  TrizumFeatureFlagsProvider,
  type EvaluateFeatureFlags,
} from "#src/lib/featureFlags/trizumFeatureFlagsProvider.ts";
import type { FeatureFlagsResponse } from "#src/lib/api/featureFlagsContract.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import type {
  getNativeAppUpdateState,
  performNativeAppUpdate,
  resumeNativeAppUpdate,
} from "#src/lib/nativeAppUpdate.ts";
import { ForcedUpdateGate } from "./ForcedUpdateGate.tsx";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import type { UpdateAction } from "./UpdateContext.tsx";
import { UpdateController } from "./UpdateController.tsx";
import { UpdateControllerNative } from "./UpdateControllerNative.tsx";

function flagResponse(cutoff: string): FeatureFlagsResponse {
  return {
    userId: null,
    flags: { forceUpdateUpToVersion: { value: cutoff } },
    latestVersion: "1.18.0",
  };
}

const blockedFlags = flagResponse("1.15.0");

let root: Root;
let container: HTMLDivElement;
let appStateListener: ((state: AppState) => void) | undefined;

function createHarness({
  platform = "android",
  flags = blockedFlags,
  updateAction = "install",
}: {
  platform?: "web" | "android";
  flags?: FeatureFlagsResponse | null;
  updateAction?: UpdateAction | null;
} = {}) {
  vi.spyOn(Capacitor, "getPlatform").mockReturnValue(platform);
  const evaluate = vi.fn<EvaluateFeatureFlags>();

  if (flags) evaluate.mockResolvedValue(flags);
  else evaluate.mockRejectedValue(new Error("offline"));

  const provider = new TrizumFeatureFlagsProvider({ evaluate, storage: null });
  const i18n = initializeI18n("en");

  const updates = {
    getNativeAppUpdateState: vi
      .fn<typeof getNativeAppUpdateState>()
      .mockResolvedValue({ updateAction }),
    resumeNativeAppUpdate: vi
      .fn<typeof resumeNativeAppUpdate>()
      .mockResolvedValue({ status: "unavailable" }),
    performNativeAppUpdate: vi
      .fn<typeof performNativeAppUpdate>()
      .mockResolvedValue({ status: "canceled" }),
  };

  const track = vi.fn<React.ComponentProps<typeof ForcedUpdateGate>["track"] & {}>();

  async function render({
    appVersion = "1.15.0",
    strict = false,
    launchCheckWindowMs,
    sessionPending = false,
    userId,
  }: {
    appVersion?: string;
    strict?: boolean;
    launchCheckWindowMs?: number;
    sessionPending?: boolean;
    userId?: string;
  } = {}) {
    const gate = (
      <ForcedUpdateGate track={track} appVersion={appVersion}>
        <p>App content</p>
      </ForcedUpdateGate>
    );

    const tree = (
      <I18nProvider i18n={i18n}>
        <PwaUIProvider>
          <FeatureFlagsBoundary
            provider={provider}
            platform={platform}
            appVersion={appVersion}
            sessionPending={sessionPending}
            userId={userId}
            listenForForeground={() => () => {}}
          >
            {platform === "web" ? (
              <UpdateController appVersion={appVersion}>{gate}</UpdateController>
            ) : (
              <UpdateControllerNative
                updates={updates}
                appVersion={appVersion}
                launchCheckWindowMs={launchCheckWindowMs}
                subscribeToAppState={(listener) => {
                  appStateListener = listener;

                  const handle: PluginListenerHandle = { remove: () => Promise.resolve() };

                  return Promise.resolve(handle);
                }}
              >
                {gate}
              </UpdateControllerNative>
            )}
          </FeatureFlagsBoundary>
        </PwaUIProvider>
      </I18nProvider>
    );

    await act(async () => root.render(strict ? <StrictMode>{tree}</StrictMode> : tree));
  }

  return { evaluate, updates, track, render };
}

async function foreground() {
  await act(async () => appStateListener?.({ isActive: true }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });

  return { promise, resolve };
}

/** The screen's only button. */
function updateButton() {
  return container.querySelector("button");
}

beforeEach(() => {
  // SAFETY: React reads this optional test-only flag from the global object; production globals do not declare it.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  appStateListener = undefined;
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("forced update", () => {
  it.each([
    { alice: "1.15.0", bob: "", expected: "App content" },
    { alice: "", bob: "1.15.0", expected: "Update required" },
  ])(
    "waits for Bob's cutoff ($bob) when a web update arrives after switching accounts",
    async ({ alice, bob, expected }) => {
      vi.stubGlobal("navigator", { serviceWorker: {} });

      const register = vi.spyOn(pwa, "useRegisterSW").mockReturnValue({
        needRefresh: [false, () => {}],
        offlineReady: [false, () => {}],
        updateServiceWorker: async () => {},
      });

      const pending = deferred<FeatureFlagsResponse>();
      const { render, evaluate } = createHarness({ platform: "web" });

      evaluate
        .mockResolvedValueOnce({ ...flagResponse(alice), userId: "alice" })
        .mockReturnValue(pending.promise);

      await render({ userId: "alice" });
      await render({ userId: "bob" });

      // SAFETY: The launch check only reads these worker states and calls update().
      const registration = {
        active: {},
        waiting: {},
        installing: null,
        async update() {
          return this;
        },
      } as ServiceWorkerRegistration;

      await act(async () => register.mock.calls[0]?.[0]?.onRegisteredSW?.("/sw.js", registration));
      expect(container.textContent).toContain("App content");

      await act(async () => pending.resolve({ ...flagResponse(bob), userId: "bob" }));
      expect(container.textContent).toContain(expected);
    },
  );

  it("waits for the session and shares one launch request with the flags provider", async () => {
    const { render, evaluate } = createHarness();
    await render({ sessionPending: true });
    expect(evaluate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("App content");

    await render();
    expect(evaluate).toHaveBeenCalledOnce();
    expect(evaluate.mock.calls[0]?.[0].context).toMatchObject({
      appVersion: "1.15.0",
      platform: "android",
    });
    expect(container.textContent).toContain("Update required");
  });

  it("ignores an earlier account's cutoff when the session switches mid-launch", async () => {
    const { render, evaluate } = createHarness();
    const first = deferred<FeatureFlagsResponse>();
    evaluate.mockReturnValueOnce(first.promise);
    await render({ userId: "alice" });

    evaluate.mockResolvedValue({ ...blockedFlags, userId: "bob" });
    await render({ userId: "bob" });
    expect(container.textContent).toContain("Update required");
    await act(async () => first.resolve({ ...flagResponse(""), userId: "alice" }));

    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Update required");
  });

  it("takes over the app when the version is at the limit and an update is available", async () => {
    const { render, track, updates } = createHarness();
    await render({ strict: true });

    expect(container.textContent).not.toContain("App content");
    expect(container.querySelector("h1")?.textContent).toBe("Update required");
    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(updates.getNativeAppUpdateState).toHaveBeenLastCalledWith({
      appVersion: "1.15.0",
      latestVersion: "1.18.0",
    });
    expect(track.mock.calls).toEqual([
      ["forced_update_shown", { appVersion: "1.15.0", platform: "android" }],
    ]);

    await foreground();
    expect(container.textContent).toContain("Update required");
    expect(track).toHaveBeenCalledOnce();
  });

  it.each<{
    name: string;
    appVersion: string;
    flags: FeatureFlagsResponse | null;
    updateAction: UpdateAction | null;
  }>([
    {
      name: "newer than the limit",
      appVersion: "1.15.1",
      flags: blockedFlags,
      updateAction: "install",
    },
    {
      name: "without a newer version",
      appVersion: "1.0.0",
      flags: blockedFlags,
      updateAction: null,
    },
    {
      name: "when flags cannot be loaded",
      appVersion: "1.0.0",
      flags: null,
      updateAction: "install",
    },
    {
      name: "when flags belong to a different account",
      appVersion: "1.0.0",
      flags: { ...blockedFlags, userId: "another-user" },
      updateAction: "install",
    },
    {
      name: "when the Worker has no cutoff flag",
      appVersion: "1.0.0",
      flags: { userId: null, flags: {} },
      updateAction: "install",
    },
    {
      name: "with a malformed cutoff",
      appVersion: "1.0.0",
      flags: flagResponse("1.15.0-beta.1"),
      updateAction: "install",
    },
    {
      name: "when the limit is off",
      appVersion: "1.0.0",
      flags: flagResponse(""),
      updateAction: "install",
    },
  ])("leaves the app usable $name", async ({ appVersion, flags, updateAction }) => {
    const { render, track } = createHarness({ flags, updateAction });
    await render({ appVersion });

    expect(container.textContent).toContain("App content");
    expect(container.querySelector("h1")).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it("lets a foreground check clear the screen, which then stays cleared", async () => {
    const { render, evaluate } = createHarness();
    await render();
    expect(container.textContent).toContain("Update required");

    evaluate.mockResolvedValue(flagResponse("1.14.0"));
    await foreground();
    expect(container.textContent).toContain("App content");

    evaluate.mockResolvedValue(blockedFlags);
    await foreground();
    expect(container.textContent).toContain("App content");
    expect(container.querySelector("h1")).toBeNull();
  });

  it("never raises the screen after launch", async () => {
    const { render, evaluate, updates, track } = createHarness({
      flags: flagResponse(""),
    });

    await render();
    expect(container.textContent).toContain("App content");

    evaluate.mockResolvedValue(blockedFlags);
    await foreground();

    // The foreground check still refreshes the ordinary update state.
    expect(updates.getNativeAppUpdateState).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("App content");
    expect(track).not.toHaveBeenCalled();
  });

  it("ignores the last good cutoff when refresh fails, even before the store answers", async () => {
    const { render, evaluate, updates } = createHarness();
    await render();
    expect(container.textContent).toContain("Update required");

    const storeCheck = deferred<{ updateAction: UpdateAction | null }>();
    updates.getNativeAppUpdateState.mockReturnValue(storeCheck.promise);
    evaluate.mockRejectedValue(new Error("offline"));
    await foreground();

    expect(container.textContent).toContain("App content");
    await act(async () => storeCheck.resolve({ updateAction: "install" }));
    expect(container.textContent).toContain("App content");
  });

  it("fails open when the launch check outlasts its window", async () => {
    const { render, updates, track } = createHarness();
    const storeCheck = deferred<{ updateAction: UpdateAction | null }>();
    updates.getNativeAppUpdateState.mockReturnValue(storeCheck.promise);
    await render({ launchCheckWindowMs: 10 });

    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    await act(async () => storeCheck.resolve({ updateAction: "install" }));

    expect(container.textContent).toContain("App content");
    expect(track).not.toHaveBeenCalled();
  });

  it("asks installs outside Google Play to download the newest version", async () => {
    const { render, updates } = createHarness({ updateAction: "download" });
    await render();

    expect(container.textContent).toContain(
      "Download the newest version from wherever you got trizum, or from GitHub",
    );
    expect(updateButton()?.textContent).toBe("Open GitHub releases");
    await act(async () => updateButton()?.click());
    expect(updates.performNativeAppUpdate).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain("App content");
  });

  it("asks devices on an older iOS to update the system first, with nothing to press", async () => {
    const { render, track } = createHarness({ updateAction: "update-os" });
    await render();

    expect(container.querySelector("h1")?.textContent).toBe("Update iOS first");
    expect(container.textContent).toContain("Settings → General → Software Update");
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).not.toContain("App content");
    expect(track).toHaveBeenCalledWith("forced_update_shown", {
      appVersion: "1.15.0",
      platform: "android",
    });
  });

  it("starts the update and keeps the screen when the user returns without updating", async () => {
    const { render, track, updates } = createHarness();
    await render();

    await act(async () => updateButton()?.click());

    expect(updates.performNativeAppUpdate).toHaveBeenCalledWith({
      appVersion: "1.15.0",
      latestVersion: "1.18.0",
    });
    expect(track).toHaveBeenLastCalledWith("forced_update_requested", {
      appVersion: "1.15.0",
      platform: "android",
    });
    expect(container.textContent).toContain("Update required");
    expect(container.textContent).not.toContain("App content");
  });

  it("keeps the button usable when the store check after an update attempt hangs", async () => {
    const { render, updates } = createHarness();
    await render();

    updates.getNativeAppUpdateState.mockReturnValue(new Promise(() => {}));
    await act(async () => updateButton()?.click());
    await act(async () => updateButton()?.click());

    expect(updates.performNativeAppUpdate).toHaveBeenCalledTimes(2);
  });
});
