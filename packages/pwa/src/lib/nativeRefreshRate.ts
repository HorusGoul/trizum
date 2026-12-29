import type { HighRefreshRatePlugin } from "@ajuarezso/capacitor-high-refresh-rate";
import { App } from "@capacitor/app";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { getLogger } from "./log.ts";
import { listenForAppState } from "./nativeAppLifecycle.ts";

const idleMs = 1_500;
const logger = getLogger("nativeRefreshRate");

type RefreshRate = Pick<HighRefreshRatePlugin, "getInfo" | "enable" | "disable" | "setTargetFps">;

function reportError(error: Error) {
  logger.warn("Could not change the native refresh rate", { error });
}

export function connectNativeRefreshRate({
  load = () => import("@ajuarezso/capacitor-high-refresh-rate"),
  subscribe = listenForAppState,
  getState = () => App.getState(),
}: {
  load?: () => Promise<{ HighRefreshRate: RefreshRate }>;
  subscribe?: typeof listenForAppState;
  getState?: typeof App.getState;
} = {}) {
  const platform = Capacitor.getPlatform();

  if (
    (platform !== "ios" && platform !== "android") ||
    !Capacitor.isPluginAvailable("HighRefreshRate")
  ) {
    return;
  }

  const events = new AbortController();
  let listener: PluginListenerHandle | undefined;
  let active: boolean | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let pending = Promise.resolve();
  let plugin: RefreshRate;
  let maxHz: number;
  let webViewConfigured = false;

  function release() {
    if (idleTimer === undefined) return;
    clearTimeout(idleTimer);
    idleTimer = undefined;
    // Our 0.7.1 patch stops the iOS display link without resetting WebKit.
    pending = pending
      .then(async () => {
        await plugin.disable();
      })
      .catch(reportError);
  }

  function activity() {
    if (!active || document.hidden || events.signal.aborted) return;

    // Only cross the bridge at the edges of an interaction, including momentum scrolling.
    if (idleTimer === undefined) {
      pending = pending
        .then(async () => {
          if (idleTimer === undefined) return;

          if (webViewConfigured) {
            await plugin.setTargetFps({ targetHz: maxHz });
          } else {
            // enable() configures WebKit once on iOS. Android selects the fastest
            // mode at the current resolution each time the window becomes active.
            await plugin.enable();
            webViewConfigured = platform === "ios";
          }
        })
        .catch(reportError);
    }

    clearTimeout(idleTimer);
    idleTimer = setTimeout(release, idleMs);
  }

  function syncVisibility() {
    if (active && !document.hidden) activity();
    else release();
  }

  function disconnect() {
    events.abort();
    release();
    void listener?.remove().catch(reportError);
    listener = undefined;
  }

  async function connect() {
    plugin = (await load()).HighRefreshRate;

    if (events.signal.aborted) return;
    maxHz = (await plugin.getInfo()).maxHz;

    if (events.signal.aborted || !Number.isFinite(maxHz) || maxHz <= 60) return;

    listener = await subscribe(({ isActive }) => {
      active = isActive;
      syncVisibility();
    });

    if (events.signal.aborted) return disconnect();

    const state = await getState();

    if (events.signal.aborted) return;
    active ??= state.isActive;

    const options = { capture: true, passive: true, signal: events.signal };

    for (const event of ["pointerdown", "pointermove", "pointerup", "scroll", "keydown"]) {
      document.addEventListener(event, activity, options);
    }

    document.addEventListener("visibilitychange", syncVisibility, options);
    syncVisibility();
  }

  void connect().catch((error) => {
    disconnect();
    reportError(error);
  });

  return disconnect;
}
