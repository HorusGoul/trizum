// PROTOTYPE — throwaway. See ./README.md.
//
// Drives the visual transition between the two screens involved in a push, a
// pop, or a back gesture. `begin` / `update` / `end` is the interface a native
// gesture source (Android predictive back, an iOS edge pan) would call.
//
// Finger-driven frames write inline styles. Everything that plays on its own
// (settle, push, pop) is a Web Animation on transform and opacity, so it keeps
// running on the compositor while a new screen mounts on the main thread.

import type { StackCoordinator } from "./stackCoordinator.ts";

export type TransitionStyle = "ios" | "android";

export type BelowMode = "hidden" | "warm";

export interface PresenterSettings {
  style: TransitionStyle;
  /** `hidden`: the screen below sits in a hidden <Activity>. `warm`: it stays mounted and laid out. */
  below: BelowMode;
}

export interface PresenterState {
  phase: "idle" | "gesture" | "settling" | "push" | "pop";
  progress: number;
  settings: PresenterSettings;
  /** Time from `begin()` to the first frame with the screen below painted. */
  revealMs: number | undefined;
  /** Longest main-thread stall while the last animation played. The animation itself is composited. */
  mainThreadStallMs: number | undefined;
  /** How long the last push waited for the new screen before sliding it in. */
  pushWaitMs: number | undefined;
}

interface Frame {
  moving: { transform: string; opacity: string; transformOrigin: string };
  under: { transform: string };
  dim: { opacity: string };
}

const settingsKey = "__PROTOTYPE_stackNavigator_settings";
const easing = "cubic-bezier(0.32, 0.72, 0, 1)";

/** A push slides in an empty screen rather than wait longer than this for its content. */
const PUSH_WAIT_LIMIT_MS = 120;

function readSettings(): PresenterSettings {
  const defaults: PresenterSettings = { style: "ios", below: "hidden" };

  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(settingsKey) ?? "{}") };
  } catch {
    return defaults;
  }
}

export function createStackPresenter<Router>(
  coordinator: StackCoordinator<Router>,
  /** Resolves once the entry's screen has rendered its content. */
  whenScreenReady: (router: Router) => Promise<void>,
) {
  // A screen and the overlay layer its modals, menus and popovers portal into.
  const elements = new Map<string, HTMLElement>();
  const listeners = new Set<() => void>();
  let running: Animation[] = [];
  /** Set by `finishNow`: animations complete at once until the stack is idle. */
  let hurried = false;
  /** Dialog parts given inline styles, so `clear` can reset them. */
  const styledParts = new Set<HTMLElement>();
  let dim: HTMLElement | null = null;
  let stallProbe = 0;
  let beganAt = 0;
  let committed = false;
  let transitionTopId: number | undefined;
  /** Bumped whenever the current animation is abandoned, so stale callbacks do nothing. */
  let generation = 0;

  let state: PresenterState = {
    phase: "idle",
    progress: 0,
    settings: readSettings(),
    revealMs: undefined,
    mainThreadStallMs: undefined,
    pushWaitMs: undefined,
  };

  function set(patch: Partial<PresenterState>) {
    if (patch.phase === "idle") hurried = false;

    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  function elementsOf(id: number | undefined) {
    return [elements.get(`${id}:screen`), elements.get(`${id}:layer`)].filter(
      (element) => element !== undefined,
    );
  }

  /** What slides on top, what is revealed underneath, and whether the top one is a modal. */
  function pair() {
    const { top, below, leaving } = coordinator.getSnapshot();
    const [moving, under] = state.phase === "pop" ? [leaving, top] : [top, below];

    return {
      moving: elementsOf(moving?.id),
      under: elementsOf(under?.id),
      modal: moving?.presentation === "modal",
    };
  }

  function frameAt(progress: number, modal: boolean): Frame {
    const revealed = Math.min(progress, 1);

    if (modal) {
      // A modal closes in place: what is under it never moved, so nothing is revealed.
      return {
        moving: {
          transform: `scale(${1 - revealed * 0.06})`,
          opacity: String(1 - revealed),
          transformOrigin: "50% 50%",
        },
        under: { transform: "none" },
        dim: { opacity: "0" },
      };
    }

    const androidGesture =
      state.settings.style === "android" &&
      (state.phase === "gesture" || state.phase === "settling");

    if (androidGesture) {
      // 0..1 shrinks with the finger, 1..2 is the committed exit.
      const exit = Math.max(progress - 1, 0);

      return {
        moving: {
          transform: `translate3d(${revealed * 4 + exit * 100}%,0,0) scale(${1 - revealed * 0.1})`,
          opacity: String(1 - exit),
          transformOrigin: `50% ${window.scrollY + window.innerHeight / 2}px`,
        },
        under: { transform: "translate3d(0,0,0)" },
        dim: { opacity: String((1 - revealed) * 0.3) },
      };
    }

    return {
      moving: {
        transform: `translate3d(${progress * 100}%,0,0)`,
        opacity: "1",
        transformOrigin: "50% 50%",
      },
      under: { transform: `translate3d(${(1 - revealed) * -28}%,0,0)` },
      dim: { opacity: String((1 - revealed) * 0.3) },
    };
  }

  /** The overlay layer is viewport-sized, so it always transforms around its own centre. */
  function forElement(element: HTMLElement, frame: Frame["moving"]) {
    return element.dataset.prototypeLayer === undefined
      ? frame
      : { ...frame, transformOrigin: "50% 50%" };
  }

  /**
   * A dialog marks its backdrop and its panel so each gets its own motion. The
   * backdrop must fade by itself: fading an ancestor instead isolates the
   * dialog from the page, and a blurred backdrop then has nothing to blur
   * until the fade ends, so it pops in.
   */
  function modalParts(moving: HTMLElement[]) {
    const find = (selector: string) =>
      moving.flatMap((element) => [...element.querySelectorAll<HTMLElement>(selector)]);

    return {
      backdrops: find("[data-stack-modal-backdrop]"),
      panels: find("[data-stack-modal-panel]"),
    };
  }

  function modalPartFrames(progress: number) {
    const closed = Math.min(progress, 1);

    return {
      backdrop: { opacity: String(1 - closed) },
      panel: { transform: `scale(${1 - closed * 0.06})` },
    };
  }

  function stopAnimations() {
    generation++;
    cancelAnimationFrame(stallProbe);
    running.forEach((animation) => animation.cancel());
    running = [];
  }

  function apply(progress: number) {
    const { moving, under, modal } = pair();
    const frame = frameAt(progress, modal);

    const parts = modal ? modalParts(moving) : undefined;

    if (parts && parts.backdrops.length > 0) {
      const partFrame = modalPartFrames(progress);

      // The dialog's own parts move; the entry around them stays put and opaque.
      for (const element of moving) {
        element.style.opacity = "";
        element.style.transform = "";
      }

      for (const element of parts.backdrops) Object.assign(element.style, partFrame.backdrop);

      for (const element of parts.panels) Object.assign(element.style, partFrame.panel);

      [...parts.backdrops, ...parts.panels].forEach((element) => styledParts.add(element));
    } else {
      // Also the state a modal is held in before its dialog has mounted: invisible.
      for (const element of moving) {
        Object.assign(element.style, forElement(element, frame.moving));

        if (!modal) element.style.boxShadow = "0 0 32px rgb(0 0 0 / 0.35)";
      }
    }

    for (const element of under) Object.assign(element.style, frame.under);

    if (dim) Object.assign(dim.style, frame.dim);
  }

  function clear() {
    stopAnimations();

    for (const element of elements.values()) {
      element.style.transform = "";
      element.style.transformOrigin = "";
      element.style.opacity = "";
      element.style.boxShadow = "";
    }

    for (const element of styledParts) {
      element.style.transform = "";
      element.style.opacity = "";
    }

    styledParts.clear();

    if (dim) dim.style.opacity = "0";
  }

  function animate(from: number, to: number, done: () => void) {
    stopAnimations();

    const current = generation;
    const { moving, under, modal } = pair();
    const [first, last] = [frameAt(from, modal), frameAt(to, modal)];

    const options: KeyframeAnimationOptions = {
      duration: hurried ? 1 : Math.max(160, 340 * Math.min(Math.abs(to - from), 1)),
      easing,
      fill: "forwards",
    };

    apply(from);

    const parts = modal ? modalParts(moving) : undefined;
    const [firstPart, lastPart] = [modalPartFrames(from), modalPartFrames(to)];

    running = [
      ...(parts && parts.backdrops.length > 0
        ? [
            ...parts.backdrops.map((element) =>
              element.animate([firstPart.backdrop, lastPart.backdrop], options),
            ),
            ...parts.panels.map((element) =>
              element.animate([firstPart.panel, lastPart.panel], options),
            ),
          ]
        : moving.map((element) =>
            element.animate(
              [forElement(element, first.moving), forElement(element, last.moving)],
              options,
            ),
          )),
      ...under.map((element) => element.animate([first.under, last.under], options)),
      ...(dim ? [dim.animate([first.dim, last.dim], options)] : []),
    ];

    let lastTick = performance.now();
    let stall = 0;

    const probe = (now: number) => {
      stall = Math.max(stall, now - lastTick);
      lastTick = now;
      stallProbe = requestAnimationFrame(probe);
    };

    stallProbe = requestAnimationFrame(probe);

    void Promise.all(running.map((animation) => animation.finished)).then(
      () => {
        if (current !== generation) return;

        cancelAnimationFrame(stallProbe);
        state = { ...state, progress: to, mainThreadStallMs: Math.round(stall) };
        done();
      },
      () => {
        // Cancelled: whoever cancelled it owns the next state.
      },
    );
  }

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    getState: () => state,
    /**
     * Jumps whatever is playing to its end state, and keeps anything queued
     * behind it instant, until the stack is idle again. A new back gesture
     * calls this so it never has to be dropped.
     */
    finishNow: () => {
      if (state.phase === "idle" || state.phase === "gesture") return;

      hurried = true;
      running.forEach((animation) => animation.finish());
    },
    register: (id: number, slot: "screen" | "layer", element: HTMLElement | null) => {
      if (element) elements.set(`${id}:${slot}`, element);
      else elements.delete(`${id}:${slot}`);
    },
    registerDim: (element: HTMLElement | null) => {
      dim = element;
    },
    setSettings: (patch: Partial<PresenterSettings>) => {
      const settings = { ...state.settings, ...patch };
      localStorage.setItem(settingsKey, JSON.stringify(settings));
      set({ settings });
    },

    begin: () => {
      const { top, below } = coordinator.getSnapshot();

      // With an in-screen overlay open, back closes that overlay: there is nothing to peek.
      if (state.phase !== "idle" || !below || top.currentIndex > top.index) return false;

      beganAt = performance.now();
      set({ phase: "gesture", progress: 0, revealMs: undefined });
      apply(0);

      return true;
    },
    update: (progress: number) => {
      if (state.phase !== "gesture") return;

      const clamped = Math.min(Math.max(progress, 0), 1);
      apply(clamped);
      set({ progress: clamped });
    },
    end: (commit: boolean) => {
      if (state.phase !== "gesture") return;

      const from = state.progress;
      const twoPhaseExit = state.settings.style === "android" && !pair().modal;
      const to = commit ? (twoPhaseExit ? 2 : 1) : 0;
      set({ phase: "settling" });
      animate(from, to, () => {
        if (commit) {
          // Hold the final frame until the real history pop lands; `sync` finishes the hand-over.
          committed = true;
          coordinator.popWithoutTransition();

          return;
        }

        clear();
        set({ phase: "idle", progress: 0 });
      });
    },

    /** Called before paint whenever the screen below becomes visible. */
    markRevealed: () => {
      if (state.phase !== "gesture") return;

      // The screen below registers its element only once it is shown again, which
      // is after the first gesture frames were applied.
      apply(state.progress);

      if (state.revealMs !== undefined) return;

      requestAnimationFrame(() => set({ revealMs: Math.round(performance.now() - beganAt) }));
    },

    /** Called before paint after every stack change. */
    sync: () => {
      const { transition, top } = coordinator.getSnapshot();

      if (committed) {
        committed = false;
        clear();
        set({ phase: "idle", progress: 0 });

        return;
      }

      if (state.phase === "gesture" || state.phase === "settling") return;

      // An in-place replace republishes the same transition; let it keep running.
      if (transition && state.phase === transition && transitionTopId === top.id) return;

      transitionTopId = transition ? top.id : undefined;
      clear();

      if (!transition) {
        if (state.phase !== "idle") set({ phase: "idle", progress: 0 });

        return;
      }

      const finish = () => {
        clear();
        set({ phase: "idle", progress: 0 });
        coordinator.finishTransition();
      };

      if (transition === "pop") {
        set({ phase: "pop", progress: 0 });
        animate(0, 1, finish);

        return;
      }

      // Park the new screen off-screen until it has content, then slide it in.
      set({ phase: "push", progress: 1 });
      apply(1);

      const current = generation;
      const waitingSince = performance.now();

      void Promise.race([
        whenScreenReady(top.router),
        new Promise((resolve) => setTimeout(resolve, PUSH_WAIT_LIMIT_MS)),
      ]).then(() => {
        if (current !== generation) return;

        state = { ...state, pushWaitMs: Math.round(performance.now() - waitingSince) };
        animate(1, 0, finish);
      });
    },
  };
}

export type StackPresenter = ReturnType<typeof createStackPresenter>;
