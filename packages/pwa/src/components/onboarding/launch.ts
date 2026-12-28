import { useSyncExternalStore } from "react";

const seenKey = "trizum.onboarding.seen";
let pending = false;
const listeners = new Set<() => void>();

// Read the original entry before the router consumes callback parameters.
// Native links can arrive after Home has mounted.
export function beginLaunch(url: URL) {
  pending = url.pathname === "/" && !url.search && !url.hash && !localStorage.getItem(seenKey);
}

export function consumeLaunch() {
  if (!pending) return;
  pending = false;

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function hasPendingLaunch() {
  return pending;
}

export function usePendingLaunch() {
  return useSyncExternalStore(subscribe, hasPendingLaunch);
}

export function markSeen() {
  consumeLaunch();
  localStorage.setItem(seenKey, "1");
}
