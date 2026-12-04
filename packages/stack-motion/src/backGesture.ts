// The one place a back gesture enters the app. Whatever is on top answers it:
// an open sheet is dragged closed, then an overlay kept in the screen's URL,
// otherwise the stack peeks the screen below or closes the modal entry. With
// nothing to animate, a committed gesture is a plain history back.

import type { StackPresenter } from "./stackPresenter.js";

interface GestureTarget {
  update: (progress: number) => void;
  /** `velocity` is the gesture's speed at release, in progress per second. */
  end: (commit: boolean, velocity: number) => void;
}

/** Release velocity is measured over the last stretch of the gesture, not its whole length. */
const VELOCITY_WINDOW_MS = 100;

export type SwipeEdge = "left" | "right";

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
  overlayTarget: () =>
    | {
        begin?: () => void;
        update: (progress: number) => void;
        cancel: (velocity?: number) => void;
        commit?: () => void;
      }
    | undefined;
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
  let pending: { progress: number; ended: boolean | undefined; edge: SwipeEdge } | undefined;
  const samples: { progress: number; at: number }[] = [];
  let state: BackGestureState = { target: undefined, progress: 0 };

  function set(next: BackGestureState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function start(edge: SwipeEdge) {
    const sheet = beginSheetGesture();

    if (sheet) {
      active = sheet;
      set({ target: "sheet", progress: 0 });

      return;
    }

    const overlay = overlayTarget();

    if (overlay) {
      overlay.begin?.();
      active = {
        update: overlay.update,
        end: (commit, velocity) => {
          // The overlay keeps its dragged position and exits from there. It closes the way
          // its own close button does when it has one; otherwise through history.
          if (commit) (overlay.commit ?? back)();
          else overlay.cancel(velocity);
        },
      };
      set({ target: "overlay", progress: 0 });

      return;
    }

    // Also catches a screen that is still settling or sliding in, where it is.
    if (presenter.begin(edge)) {
      active = { update: presenter.update, end: presenter.end };
      set({ target: "stack", progress: 0 });

      return;
    }

    // The stack is busy with something that cannot be caught (a pop, or a commit
    // waiting for its history entry). Hurry it along and start once it is idle.
    if (presenter.getState().phase !== "idle") {
      pending = { progress: 0, ended: undefined, edge };
      set({ target: "pending", progress: 0 });
      presenter.finishNow();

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

    const now = performance.now();
    samples.push({ progress: clamped, at: now });

    while (samples.length > 2 && now - samples[0]!.at > VELOCITY_WINDOW_MS) samples.shift();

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
    const first = samples[0];
    const last = samples.at(-1);

    // The screen leaves the finger at the speed the finger was moving.
    const velocity =
      first && last && last.at > first.at
        ? ((last.progress - first.progress) / (last.at - first.at)) * 1000
        : 0;

    active = undefined;
    samples.length = 0;
    set({ target: undefined, progress: 0 });
    ending?.end(commit, velocity);
  }

  presenter.subscribe(() => {
    if (!pending || presenter.getState().phase !== "idle") return;

    // Outside the presenter's own notification, so it can be driven again.
    queueMicrotask(() => {
      const waited = pending;

      if (!waited || presenter.getState().phase !== "idle") return;

      pending = undefined;
      start(waited.edge);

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
    /** `edge` is the screen edge the swipe started from; Android offers both. */
    begin: (edge: SwipeEdge = "left") => {
      if (!active && !pending) start(edge);
    },
    update,
    end,
  };
}

export type BackGesture = ReturnType<typeof createBackGesture>;
