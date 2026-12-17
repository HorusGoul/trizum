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

/** Use the same stretch of motion at any input rate, including batched native events. */
const VELOCITY_WINDOW_MS = 64;

/** A few pixels of lift jitter or a batch of nearly simultaneous events can mimic a turn. */
const MIN_TURN_PROGRESS = 0.015;
const MIN_VELOCITY_MS = 4;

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
  let pending:
    | { progress: number; releaseVelocity: number | undefined; edge: SwipeEdge }
    | undefined;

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
      pending = { progress: 0, releaseVelocity: undefined, edge };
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

  function update(progress: number, at = performance.now()) {
    if (!active && !pending) return;

    const clamped = Math.min(Math.max(progress, 0), 1);

    // Keep input timestamps even when several samples land in the same display frame.
    samples.push({ progress: clamped, at });

    while (at - samples[0]!.at > VELOCITY_WINDOW_MS) samples.shift();

    if (clamped === state.progress) return;

    if (pending) pending.progress = clamped;
    else active?.update(clamped);

    set({ ...state, progress: clamped });
  }

  /** Progress per second. A pause before lifting cancels a previous flick. */
  function releaseVelocity(at: number) {
    const last = samples.at(-1);

    if (!last || at - last.at > VELOCITY_WINDOW_MS) return 0;

    // A reversal can fit entirely inside the window. Measure from the turn
    // so the forward part of the swipe cannot launch the screen backwards.
    let first = last;

    for (let index = samples.length - 2; index >= 0; index--) {
      const earlier = samples[index]!;

      const travel = last.progress - first.progress;

      if (
        Math.abs(travel) >= MIN_TURN_PROGRESS &&
        travel * (first.progress - earlier.progress) < 0
      ) {
        break;
      }

      first = earlier;
    }

    // A real turn can be too short to time. Never borrow speed from before it.
    if (last.at - first.at < MIN_VELOCITY_MS) return 0;

    return ((last.progress - first.progress) / (last.at - first.at)) * 1000;
  }

  function end(commit: boolean, velocity = releaseVelocity(performance.now())) {
    samples.length = 0;

    if (pending) {
      // Still waiting for the stack: remember the outcome and replay it once it is idle.
      if (commit) pending.releaseVelocity = velocity;
      else {
        pending = undefined;
        set({ target: undefined, progress: 0 });
      }

      return;
    }

    const ending = active;
    active = undefined;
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

      active?.update(waited.progress);
      set({ ...state, progress: waited.progress });

      if (waited.releaseVelocity !== undefined) end(true, waited.releaseVelocity);
    });
  });

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    getState: () => state,
    /** `edge` is the screen edge the swipe started from; Android offers both. */
    begin: (edge: SwipeEdge = "left", at?: number) => {
      if (active || pending) return;

      if (at !== undefined) samples.push({ progress: 0, at });
      start(edge);
    },
    update,
    releaseVelocity,
    end,
  };
}

export type BackGesture = ReturnType<typeof createBackGesture>;
