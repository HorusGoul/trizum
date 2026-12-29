// @vitest-environment jsdom

import type { SystemBarsStyleOptions } from "@capacitor/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

it("keeps light status icons until both dark surfaces close, even across palette changes", async () => {
  const nativePromise = vi
    .fn<(plugin: string, method: string, options: SystemBarsStyleOptions) => Promise<void>>()
    .mockResolvedValue(undefined);

  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("androidBridge", {});
  vi.stubGlobal("Capacitor", {
    PluginHeaders: [{ name: "SystemBars", methods: [{ name: "setStyle", rtype: "promise" }] }],
    nativePromise,
  });
  const { setAppearance, useDarkStatusBarBackground } = await import("./appearance.ts");
  const root = createRoot(document.createElement("div"));

  function Surfaces({ offline, scanner }: { offline: boolean; scanner: boolean }) {
    useDarkStatusBarBackground(offline);
    useDarkStatusBarBackground(scanner);

    return null;
  }

  const render = (offline: boolean, scanner: boolean) =>
    act(async () => root.render(<Surfaces offline={offline} scanner={scanner} />));

  const statusStyles = () =>
    nativePromise.mock.calls
      .filter(([, , options]) => options.bar === "StatusBar")
      .map(([, , options]) => options.style);

  try {
    await act(async () => setAppearance("light"));
    await render(true, false);
    await render(true, true);
    await render(false, true);
    expect(statusStyles()).toEqual(["LIGHT", "DARK"]);
    await act(async () => setAppearance("dark"));
    await act(async () => setAppearance("light"));
    expect(statusStyles().slice(-2)).toEqual(["DARK", "DARK"]);
    expect(nativePromise).toHaveBeenCalledWith("SystemBars", "setStyle", {
      bar: "NavigationBar",
      style: "LIGHT",
    });
    await render(false, false);
    expect(statusStyles().at(-1)).toBe("LIGHT");
    await render(false, true);
    await act(async () => setAppearance("dark"));
    await render(false, false);
    expect(statusStyles().at(-1)).toBe("DARK");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
