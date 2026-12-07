// @vitest-environment jsdom

import type { AppState } from "@capacitor/app";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { I18nProvider } from "@lingui/react";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppConfig, LoadAppConfig } from "#src/lib/appConfig.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import type {
  getNativeAppUpdateState,
  performNativeAppUpdate,
  resumeNativeAppUpdate,
} from "#src/lib/nativeAppUpdate.ts";
import { ForcedUpdateGate } from "./ForcedUpdateGate.tsx";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import type { UpdateAction } from "./UpdateContext.tsx";
import { UpdateControllerNative } from "./UpdateControllerNative.tsx";

const blockedConfig: AppConfig = { forceUpdateUpToVersion: "1.15.0", latestVersion: "1.18.0" };

let root: Root;
let container: HTMLDivElement;
let appStateListener: ((state: AppState) => void) | undefined;

function createHarness({
  config = blockedConfig,
  updateAction = "install",
}: { config?: AppConfig | null; updateAction?: UpdateAction | null } = {}) {
  const loadConfig = vi.fn<LoadAppConfig>().mockResolvedValue(config);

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
  }: { appVersion?: string; strict?: boolean; launchCheckWindowMs?: number } = {}) {
    const tree = (
      <I18nProvider i18n={initializeI18n("en")}>
        <PwaUIProvider>
          <UpdateControllerNative
            updates={updates}
            loadConfig={loadConfig}
            appVersion={appVersion}
            launchCheckWindowMs={launchCheckWindowMs}
            subscribeToAppState={(listener) => {
              appStateListener = listener;

              const handle: PluginListenerHandle = { remove: () => Promise.resolve() };

              return Promise.resolve(handle);
            }}
          >
            <ForcedUpdateGate track={track} appVersion={appVersion}>
              <p>App content</p>
            </ForcedUpdateGate>
          </UpdateControllerNative>
        </PwaUIProvider>
      </I18nProvider>
    );

    await act(async () => root.render(strict ? <StrictMode>{tree}</StrictMode> : tree));
  }

  return { loadConfig, updates, track, render };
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
  vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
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
  vi.restoreAllMocks();
});

describe("forced update", () => {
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
    config: AppConfig | null;
    updateAction: UpdateAction | null;
  }>([
    {
      name: "newer than the limit",
      appVersion: "1.15.1",
      config: blockedConfig,
      updateAction: "install",
    },
    {
      name: "without a newer version",
      appVersion: "1.0.0",
      config: blockedConfig,
      updateAction: null,
    },
    {
      name: "when the config can't be loaded",
      appVersion: "1.0.0",
      config: null,
      updateAction: "install",
    },
    {
      name: "when the limit is off",
      appVersion: "1.0.0",
      config: { forceUpdateUpToVersion: null, latestVersion: "1.18.0" },
      updateAction: "install",
    },
  ])("leaves the app usable $name", async ({ appVersion, config, updateAction }) => {
    const { render, track } = createHarness({ config, updateAction });
    await render({ appVersion });

    expect(container.textContent).toContain("App content");
    expect(container.querySelector("h1")).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it("lets a foreground check clear the screen, which then stays cleared", async () => {
    const { render, loadConfig } = createHarness();
    await render();
    expect(container.textContent).toContain("Update required");

    loadConfig.mockResolvedValue({ forceUpdateUpToVersion: "1.14.0", latestVersion: "1.18.0" });
    await foreground();
    expect(container.textContent).toContain("App content");

    loadConfig.mockResolvedValue(blockedConfig);
    await foreground();
    expect(container.textContent).toContain("App content");
    expect(container.querySelector("h1")).toBeNull();
  });

  it("never raises the screen after launch", async () => {
    const { render, loadConfig, updates, track } = createHarness({
      config: { forceUpdateUpToVersion: null, latestVersion: "1.18.0" },
    });

    await render();
    expect(container.textContent).toContain("App content");

    loadConfig.mockResolvedValue(blockedConfig);
    await foreground();

    // The foreground check still refreshes the ordinary update state.
    expect(updates.getNativeAppUpdateState).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("App content");
    expect(track).not.toHaveBeenCalled();
  });

  it("releases the screen as soon as a cleared policy loads, before the store answers", async () => {
    const { render, loadConfig, updates } = createHarness();
    await render();
    expect(container.textContent).toContain("Update required");

    const storeCheck = deferred<{ updateAction: UpdateAction | null }>();
    updates.getNativeAppUpdateState.mockReturnValue(storeCheck.promise);
    loadConfig.mockResolvedValue(null);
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
