import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import type { HighRefreshRatePlugin } from "@ajuarezso/capacitor-high-refresh-rate";
import type { ListenForAppState } from "./nativeAppLifecycle.ts";
import { createDeferred } from "./testing/createDeferred.ts";
import type { AppState } from "@capacitor/app";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { connectNativeRefreshRate } from "./nativeRefreshRate.ts";

function setup(platform = "ios", maxHz = 120, available = true) {
  vi.spyOn(Capacitor, "getPlatform").mockReturnValue(platform);
  vi.spyOn(Capacitor, "isPluginAvailable").mockReturnValue(available);
  const info = { currentHz: 60, maxHz, supportedHz: [maxHz], unlockApplied: false };

  const plugin = {
    getInfo: vi.fn<HighRefreshRatePlugin["getInfo"]>().mockResolvedValue(info),
    enable: vi.fn<HighRefreshRatePlugin["enable"]>().mockResolvedValue(info),
    disable: vi.fn<HighRefreshRatePlugin["disable"]>().mockResolvedValue(info),
    setTargetFps: vi.fn<HighRefreshRatePlugin["setTargetFps"]>().mockResolvedValue(info),
  };

  const load = vi
    .fn<() => Promise<{ HighRefreshRate: typeof plugin }>>()
    .mockResolvedValue({ HighRefreshRate: plugin });

  const remove = vi.fn<PluginListenerHandle["remove"]>().mockResolvedValue(undefined);

  const subscribe = vi.fn<ListenForAppState>().mockResolvedValue({ remove });

  const getState = vi.fn<() => Promise<AppState>>().mockResolvedValue({ isActive: true });
  const connect = () => connectNativeRefreshRate({ load, subscribe, getState });
  const appState = (isActive: boolean) => subscribe.mock.calls[0]![0]({ isActive });

  return { plugin, load, subscribe, remove, getState, connect, appState, info };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("native refresh rate", () => {
  it.each([
    ["web", true],
    ["ios", false],
    ["android", false],
  ] as const)(
    "skips %s when there is no native implementation (available %s)",
    (platform, available) => {
      const { load, connect } = setup(platform, 120, available);
      expect(connect()).toBeUndefined();
      expect(load).not.toHaveBeenCalled();
    },
  );

  it.each([60, 0, NaN])("leaves a %s Hz display alone", async (maxHz) => {
    const { plugin, subscribe, connect } = setup("android", maxHz);
    const disconnect = connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.getInfo).toHaveBeenCalledOnce();
    expect(subscribe).not.toHaveBeenCalled();
    expect(plugin.enable).not.toHaveBeenCalled();
    disconnect?.();
  });

  it("runs iOS WebKit setup once and restarts pacing after idle without per-frame calls", async () => {
    const { plugin, connect, remove } = setup();
    const disconnect = connect();
    await vi.advanceTimersByTimeAsync(1_000);

    for (let i = 0; i < 120; i++) document.dispatchEvent(new Event("scroll"));
    await vi.advanceTimersByTimeAsync(1_499);
    expect(plugin.enable).toHaveBeenCalledOnce();
    expect(plugin.setTargetFps).not.toHaveBeenCalled();
    expect(plugin.disable).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(plugin.disable).toHaveBeenCalledOnce();
    document.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.setTargetFps).toHaveBeenCalledWith({ targetHz: 120 });
    expect(plugin.enable).toHaveBeenCalledOnce();
    disconnect?.();
    document.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(plugin.disable).toHaveBeenCalledTimes(2);
    expect(plugin.setTargetFps).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
  });

  it("asks Android to select the fastest same-resolution mode only while visible and active", async () => {
    const { plugin, connect, getState, appState } = setup("android", 144);
    getState.mockResolvedValue({ isActive: false });
    const disconnect = connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.enable).not.toHaveBeenCalled();
    appState(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.enable).toHaveBeenCalledWith();
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event("visibilitychange"));
    appState(false);
    Object.assign(document, { hidden: false });
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("pointermove"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(plugin.disable).toHaveBeenCalledOnce();
    expect(plugin.enable).toHaveBeenCalledOnce();
    appState(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.enable).toHaveBeenCalledTimes(2);
    expect(plugin.setTargetFps).not.toHaveBeenCalled();
    disconnect?.();
  });

  it("removes a late subscription after teardown", async () => {
    const { plugin, connect, subscribe, remove } = setup();
    const registration = createDeferred<PluginListenerHandle>();
    subscribe.mockReturnValue(registration.promise);
    const disconnect = connect();
    await vi.advanceTimersByTimeAsync(0);
    disconnect?.();
    registration.resolve({ remove });
    await vi.advanceTimersByTimeAsync(0);
    expect(remove).toHaveBeenCalledOnce();
    expect(plugin.enable).not.toHaveBeenCalled();
  });

  it("releases a pending request when the app goes into the background", async () => {
    const { plugin, connect, appState, info } = setup();
    const enabling = createDeferred<typeof info>();
    plugin.enable.mockReturnValue(enabling.promise);
    const disconnect = connect();
    await vi.advanceTimersByTimeAsync(0);
    appState(false);
    enabling.resolve(info);
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.disable).toHaveBeenCalledOnce();
    disconnect?.();
  });

  it("contains failures while detecting support and changing rates", async () => {
    const { plugin, subscribe, connect, appState } = setup();
    plugin.getInfo.mockRejectedValueOnce(new Error("not supported"));
    connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(subscribe).not.toHaveBeenCalled();

    plugin.enable.mockRejectedValueOnce(new Error("unavailable"));
    plugin.disable.mockRejectedValueOnce(new Error("inactive"));
    const disconnect = connect();
    await vi.advanceTimersByTimeAsync(0);
    appState(false);
    appState(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.enable).toHaveBeenCalledTimes(2);
    disconnect?.();
  });
});
