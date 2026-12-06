/** Ignore a second signal this soon after the last, as focus and visibility often fire together. */
const FOREGROUND_DEDUPE_MS = 2_000;

/** Calls `listener` when the tab becomes visible or the window regains focus. */
export type ListenForWebForeground = (listener: () => void) => () => void;

export const listenForWebForeground: ListenForWebForeground = (listener) => {
  // Launch already ran its own checks; a focus event right after it is not a return.
  let lastNotifiedAt = Date.now();

  function notify() {
    if (document.visibilityState !== "visible") return;

    const now = Date.now();

    if (now - lastNotifiedAt < FOREGROUND_DEDUPE_MS) return;
    lastNotifiedAt = now;
    listener();
  }

  document.addEventListener("visibilitychange", notify);
  window.addEventListener("focus", notify);

  return () => {
    document.removeEventListener("visibilitychange", notify);
    window.removeEventListener("focus", notify);
  };
};
