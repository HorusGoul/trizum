// PROTOTYPE — throwaway. See ./README.md.
//
// The one place a back gesture enters the app. Whatever is on top answers it:
// an open sheet is dragged closed, then an overlay kept in the screen's URL,
// otherwise the stack peeks the screen below or closes the modal entry. With
// nothing to animate, a committed gesture is a plain history back.

import type { StackPresenter } from "./stackPresenter.ts";

interface GestureTarget {
  update: (progress: number) => void;
  end: (commit: boolean) => void;
}

export interface BackGestureState {
  /** `pending`: the gesture arrived while the stack was still moving and waits for it. */
  target: "sheet" | "overlay" | "stack" | "none" | "pending" | undefined;
  progress: number;
}

export function createBackGesture({
  beginSheetGesture,
  overlayTarget,
  presenter,
  back,
}: {
  /** The open overlay that lives in the URL of the top screen, if any. Back closes it. */
  overlayTarget: () => { update: (progress: number) => void; cancel: () => void } | undefined;
  /** Starts dragging the top open sheet. Undefined when no sheet is open. */
  beginSheetGesture: () => GestureTarget | undefined;
  presenter: Pick<
    StackPresenter,
    "begin" | "update" | "end" | "getState" | "subscribe" | "finishNow"
  >;
  back: () => void;
}) {
  const listeners = new Set<() => void>();
  let active: GestureTarget | undefined;
  /**
   * A gesture that arrived while a transition or the previous gesture was
   * still settling. It is never dropped: the stack is hurried to its end state
   * and the gesture starts from there, replaying whatever happened meanwhile.
   */
  let pending: { progress: number; ended: boolean | undefined } | undefined;
  let state: BackGestureState = { target: undefined, progress: 0 };

  function set(next: BackGestureState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function start() {
    const sheet = beginSheetGesture();

    if (sheet) {
      active = sheet;
      set({ target: "sheet", progress: 0 });

      return;
    }

    const overlay = overlayTarget();

    if (overlay) {
      active = {
        update: overlay.update,
        end: (commit) => {
          // The overlay keeps its dragged position and exits from there.
          if (commit) back();
          else overlay.cancel();
        },
      };
      set({ target: "overlay", progress: 0 });

      return;
    }

    if (presenter.getState().phase !== "idle") {
      pending = { progress: 0, ended: undefined };
      set({ target: "pending", progress: 0 });
      presenter.finishNow();

      return;
    }

    if (presenter.begin()) {
      active = { update: presenter.update, end: presenter.end };
      set({ target: "stack", progress: 0 });

      return;
    }

    active = {
      update: () => {},
      end: (commit) => {
        if (commit) back();
      },
    };
    set({ target: "none", progress: 0 });
  }

  function update(progress: number) {
    const clamped = Math.min(Math.max(progress, 0), 1);

    if (pending) pending.progress = clamped;
    else if (active) active.update(clamped);
    else return;

    set({ ...state, progress: clamped });
  }

  function end(commit: boolean) {
    if (pending) {
      // Still waiting for the stack: remember the outcome and replay it once it is idle.
      if (commit) pending.ended = true;
      else {
        pending = undefined;
        set({ target: undefined, progress: 0 });
      }

      return;
    }

    const ending = active;
    active = undefined;
    set({ target: undefined, progress: 0 });
    ending?.end(commit);
  }

  presenter.subscribe(() => {
    if (!pending || presenter.getState().phase !== "idle") return;

    // Outside the presenter's own notification, so it can be driven again.
    queueMicrotask(() => {
      const waited = pending;

      if (!waited || presenter.getState().phase !== "idle") return;

      pending = undefined;
      start();

      if (waited.ended) end(true);
      else update(waited.progress);
    });
  });

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    getState: () => state,
    begin: () => {
      if (!active && !pending) start();
    },
    update,
    end,
  };
}

export type BackGesture = ReturnType<typeof createBackGesture>;
