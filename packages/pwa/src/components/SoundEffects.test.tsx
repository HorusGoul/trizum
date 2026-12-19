// @vitest-environment jsdom
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { SwitchField } from "@trizum/ui/SwitchField";
import { messages as en } from "@trizum/ui/locales/en";
import { playSound } from "@trizum/ui/sounds";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import { SoundEffectsSetting } from "./SoundEffects.tsx";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("muting suppresses controls and confirmations even without writable storage or audio", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const audio = vi.fn<new () => object>(
    class {
      constructor() {
        throw new Error("Audio unavailable");
      }
    },
  );

  vi.stubGlobal("AudioContext", audio);
  vi.stubGlobal("localStorage", {
    getItem: () => "invalid",
    setItem() {
      throw new Error("Storage blocked");
    },
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  const onChange = vi.fn<(selected: boolean) => void>();

  await act(async () =>
    root.render(
      <I18nProvider i18n={setupI18n({ locale: "en", messages: { en } })}>
        <PwaUIProvider>
          <SoundEffectsSetting />
          <SwitchField label="Example" onChange={onChange} />
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  const mute = container.querySelector("button")!;
  const toggle = container.querySelector<HTMLInputElement>('[role="switch"]')!;

  expect(audio).not.toHaveBeenCalled();
  await act(async () => mute.click());
  await act(async () => toggle.click());
  playSound("success");
  expect(audio).not.toHaveBeenCalled();
  expect(onChange).toHaveBeenCalledWith(true);

  await act(async () => mute.click());
  expect(audio).toHaveBeenCalledOnce();
  await act(async () => toggle.click());
  expect(audio).toHaveBeenCalledTimes(2);
  expect(onChange).toHaveBeenLastCalledWith(false);
  await act(async () => root.unmount());
});

test("upgrading to sound profiles preserves mute and the last audible level", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("trizumSoundEffects:v1", JSON.stringify({ volume: 67, muted: true }));
  const container = document.createElement("div");
  const root = createRoot(container);

  await act(async () =>
    root.render(
      <I18nProvider i18n={setupI18n({ locale: "en", messages: { en } })}>
        <PwaUIProvider>
          <SoundEffectsSetting />
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  expect(container.querySelector<HTMLInputElement>('input[value="subtle"]')?.checked).toBe(true);

  const unmute = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Unmute sound effects"]',
  )!;

  await act(async () => unmute.click());
  expect(container.querySelector('input[type="range"]')?.getAttribute("aria-valuetext")).toBe(
    "67%",
  );
  await act(async () => root.unmount());
});
