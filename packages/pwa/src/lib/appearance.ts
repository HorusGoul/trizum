import { Capacitor, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { useSyncExternalStore } from "react";

type Appearance = "automatic" | "light" | "dark";

const storageKey = "trizum.appearance";
const listeners = new Set<() => void>();
let preference: Appearance = "automatic";

function applyAppearance() {
  const dark =
    preference === "dark" ||
    (preference === "automatic" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  root.style.removeProperty("background-color");
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

  if (meta) meta.content = dark ? "#000000" : "#fafafa";

  if (Capacitor.isNativePlatform()) {
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(
      () => {
        // Older native shells may not provide SystemBars.
      },
    );
  }
}

export function initializeAppearance() {
  try {
    const saved = localStorage.getItem(storageKey);

    if (saved === "light" || saved === "dark") preference = saved;
  } catch {
    // Keep using the device setting when storage is disabled.
  }

  applyAppearance();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (preference === "automatic") applyAppearance();
  });
}

export function setAppearance(value: Appearance) {
  preference = value;
  applyAppearance();

  try {
    localStorage.setItem(storageKey, value);
  } catch {
    // Keep the choice in memory for this session.
  }

  for (const notify of listeners) notify();
}

function subscribe(notify: () => void) {
  listeners.add(notify);

  return () => listeners.delete(notify);
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => preference);
}
