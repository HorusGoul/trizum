import { vi } from "vite-plus/test";

/**
 * Cancels lingering `setTimeout`, `setInterval`, and `requestAnimationFrame` callbacks at
 * the end of a jsdom test. Third-party sheet animations (such as `react-modal-sheet`'s
 * `waitForElement` interval) can otherwise keep polling after Vitest tears down `document`.
 */
export function trackDomTimers(): () => void {
  const nativeSetTimeout = globalThis.setTimeout;
  const nativeClearTimeout = globalThis.clearTimeout;
  const nativeSetInterval = globalThis.setInterval;
  const nativeClearInterval = globalThis.clearInterval;
  const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
  const nativeCancelAnimationFrame = window.cancelAnimationFrame.bind(window);

  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const frames = new Set<number>();
  let disposed = false;

  vi.stubGlobal(
    "setTimeout",
    (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
      if (disposed) {
        const noop = nativeSetTimeout(() => undefined, 0);

        nativeClearTimeout(noop);

        return noop;
      }

      const id = nativeSetTimeout(() => {
        timeouts.delete(id);

        if (!disposed) callback(...args);
      }, delay);

      timeouts.add(id);

      return id;
    },
  );

  vi.stubGlobal("clearTimeout", (id?: ReturnType<typeof setTimeout>) => {
    if (id !== undefined) timeouts.delete(id);
    nativeClearTimeout(id);
  });

  vi.stubGlobal(
    "setInterval",
    (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
      if (disposed) {
        const noop = nativeSetInterval(() => undefined, 0);

        nativeClearInterval(noop);

        return noop;
      }

      const id = nativeSetInterval(() => {
        if (disposed) {
          nativeClearInterval(id);
          intervals.delete(id);

          return;
        }

        callback(...args);
      }, delay);

      intervals.add(id);

      return id;
    },
  );

  vi.stubGlobal("clearInterval", (id?: ReturnType<typeof setInterval>) => {
    if (id !== undefined) intervals.delete(id);
    nativeClearInterval(id);
  });

  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    if (disposed) return 0;

    const id = nativeRequestAnimationFrame((time) => {
      frames.delete(id);

      if (!disposed) callback(time);
    });

    frames.add(id);

    return id;
  });

  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
    nativeCancelAnimationFrame(id);
  });

  return () => {
    disposed = true;

    for (const id of timeouts) nativeClearTimeout(id);

    for (const id of intervals) nativeClearInterval(id);

    for (const id of frames) nativeCancelAnimationFrame(id);

    timeouts.clear();
    intervals.clear();
    frames.clear();
  };
}
