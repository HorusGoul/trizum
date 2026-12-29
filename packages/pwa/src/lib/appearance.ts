import { Capacitor, SystemBarType, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { useLayoutEffect, useSyncExternalStore } from "react";

type Appearance = "automatic" | "light" | "dark";

const storageKey = "trizum.appearance";
const listeners = new Set<() => void>();
let preference: Appearance = "automatic";
let darkOverlays = 0;

function isDark() {
  return (
    preference === "dark" ||
    (preference === "automatic" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  );
}

function applyAppearance() {
  const dark = isDark();
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  root.style.removeProperty("background-color");
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

  if (meta) meta.content = dark ? "#000000" : "#fafafa";

  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() === "android") setBarStyle(SystemBarType.NavigationBar, dark);
    setBarStyle(SystemBarType.StatusBar, dark || darkOverlays > 0);
  }
}

function setBarStyle(bar: SystemBarType, dark: boolean) {
  void SystemBars.setStyle({
    bar,
    style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
  }).catch(() => {
    // Older native shells may not provide SystemBars.
  });
}

// The offline banner and scanner can overlap. Restore the current palette only
// when the last dark surface leaves the top inset.
export function useDarkStatusBarBackground(active: boolean) {
  useLayoutEffect(() => {
    if (!active || !Capacitor.isNativePlatform()) return;

    darkOverlays++;

    if (darkOverlays === 1) setBarStyle(SystemBarType.StatusBar, true);

    return () => {
      darkOverlays--;

      if (darkOverlays === 0) {
        setBarStyle(SystemBarType.StatusBar, isDark());
      }
    };
  }, [active]);
}

function readPreference(): Appearance {
  try {
    const saved = localStorage.getItem(storageKey);

    return saved === "light" || saved === "dark" ? saved : "automatic";
  } catch {
    return preference;
  }
}

function updateAppearance(value: Appearance) {
  preference = value;
  applyAppearance();

  for (const notify of listeners) notify();
}

export function initializeAppearance() {
  updateAppearance(readPreference());
  window.addEventListener("storage", (event) => {
    // A clear has a null key. Read the latest value in case events queued up.
    if (event.key === storageKey || event.key === null) updateAppearance(readPreference());
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (preference === "automatic") applyAppearance();
  });
}

export function setAppearance(value: Appearance) {
  try {
    localStorage.setItem(storageKey, value);
  } catch {
    // Keep the choice in memory for this session.
  }

  updateAppearance(value);
}

function subscribe(notify: () => void) {
  listeners.add(notify);

  return () => listeners.delete(notify);
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => preference);
}
