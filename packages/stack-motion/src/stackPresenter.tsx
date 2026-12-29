// Drives the visual transition between the two screens involved in a push, a
// pop, or a back gesture. `begin` / `update` / `end` is the interface a native
// gesture source (Android predictive back, an iOS edge pan) would call.
//
// While the finger is down the screen is the finger: progress maps 1:1 to
// inline transforms, no easing. Once it lifts, a spring seeded with the release
// velocity finishes the motion. Springs are sampled into Web Animations on
// transform and opacity, so they run on the compositor while a new screen
// mounts on the main thread, and they can be caught mid-flight by a new gesture.

import type { AnyRouter } from "@trizum/router";
import type { Stack, StackDriver, StackSnapshot } from "@trizum/router/stack";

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
}

interface Frame {
  moving: { transform: string; opacity?: string };
  under: { transform: string };
  dim: { opacity: string };
}

const settingsKey = "__trizum_stack_motion_settings";

/**
 * A critically damped spring over stack progress. No bounce: a full-screen page
 * that overshoots shows a gap at the edge, and nothing here is small enough to
 * want one. What makes it feel physical is the release velocity it starts with.
 */
interface Spring {
  from: number;
  to: number;
  /** Initial velocity in progress per second. */
  velocity: number;
  /** Angular frequency: 2π over the perceptual duration. */
  omega: number;
  /** Seconds until it has visibly come to rest. */
  duration: number;
}

/** Corner radius of a screen the Android back gesture has grabbed, in px. */
const GRABBED_RADIUS = 28;

/** Snap-back is fast: a slow one reads as the UI disagreeing with the user. */
const SNAP_BACK_RESPONSE = 0.26;
const COMMIT_RESPONSE = 0.34;

/** A push or pop started by a tap: no finger behind it, so it starts from rest. */
const TRANSITION_RESPONSE = 0.4;

/** Android's push is a quick fade and scale in place, not a screen travelling its full width. */
const APPEAR_RESPONSE = 0.24;

/**
 * How eagerly the grabbed Android screen follows the start of a swipe: its
 * shrink is `1 - (1 - progress) ^ GRAB_EAGERNESS`, so this is how many times
 * further it moves early on than a linear mapping would. The system's own
 * progress is already damped, which is what makes a linear mapping feel stiff.
 */
const GRAB_EAGERNESS = 4;

function springAt(spring: Spring, seconds: number) {
  const offset = spring.from - spring.to;
  const drift = spring.velocity + spring.omega * offset;
  const decay = Math.exp(-spring.omega * seconds);

  return {
    position: spring.to + (offset + drift * seconds) * decay,
    velocity: (drift - spring.omega * (offset + drift * seconds)) * decay,
  };
}

function createSpring(from: number, to: number, velocity: number, response: number): Spring {
  const spring: Spring = { from, to, velocity, omega: (2 * Math.PI) / response, duration: 0 };
  let seconds = 0;

  while (seconds < 1.2) {
    const { position, velocity: speed } = springAt(spring, seconds);

    if (Math.abs(position - to) < 0.002 && Math.abs(speed) < 0.02) break;

    seconds += 1 / 120;
  }

  return { ...spring, duration: Math.max(seconds, 1 / 60) };
}

/**
 * A modal is held invisible until its dialog has mounted, so its backdrop and panel can each
 * get their own motion. It appears without them rather than wait longer than this.
 */
const MODAL_WAIT_LIMIT_MS = 120;

/** How long a screen caught while appearing takes to finish appearing under the finger. */
const APPEAR_CATCH_MS = 120;

/**
 * `style` defaults to the platform's own back motion. Stored settings come from
 * the debug panel, so they only count where that panel exists.
 */
function readSettings(style: TransitionStyle, useStored: boolean): PresenterSettings {
  const defaults: PresenterSettings = { style, below: "hidden" };

  if (!useStored) return defaults;

  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(settingsKey) ?? "{}") };
  } catch {
    return defaults;
  }
}

export function createStackPresenter<Router extends AnyRouter>(
  coordinator: Pick<
    Stack<Router>,
    "getSnapshot" | "back" | "popWithoutTransition" | "finishTransition" | "whenScreenReady"
  >,
  /** The platform's back motion, and whether the debug panel may override it. */
  {
    style,
    debug,
    isBackTaken = () => false,
  }: {
    style: TransitionStyle;
    debug: boolean;
    /** Something outside the stack, such as an open sheet, will answer the next Back. */
    isBackTaken?: () => boolean;
  },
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
  let gestureFrame: number | undefined;
  let scrollOffset = 0;
  let viewportChanged = false;
  let cornerRadius = 0;
  let beganAt = 0;
  let committed = false;
  /** The stack's count of history events when the gesture committed. */
  let movesAtCommit = 0;
  let transitionTopId: number | undefined;
  /** The top screen when the gesture in progress began. It owns the gesture and its settle. */
  let gestureTopId: number | undefined;
  /** The spring now playing, so a new gesture can catch it at its real position and speed. */
  let playing: Spring | undefined;
  /** Where the screen was when the gesture caught it; gesture progress adds to this. */
  let caughtAt = 0;
  /** Which way the grabbed Android screen leans: away from the edge the swipe started on. */
  let lean = 1;
  /**
   * The family of frames in play. It is chosen when a motion starts and kept
   * until the stack is idle, so a caught transition never switches look mid-way.
   * - `slide`: iOS. The screen slides off to the right over a parallaxed one.
   * - `shrink`: Android back gesture. The grabbed screen shrinks with rounded
   *   corners, then fades away in place.
   * - `appear`: Android push and pop from a tap. The screen fades and scales in
   *   on top; nothing slides in from the side.
   */
  let mode: "slide" | "shrink" | "appear" = "slide";
  /**
   * How far from fully shown the screen was when a gesture caught it appearing, and when.
   * The shrink carries this on top of its own frames and lets it fade out, so the screen does
   * not jump to full opacity under the finger.
   */
  let unshown = 0;
  let unshownSince = 0;
  /** Bumped whenever the current animation is abandoned, so stale callbacks do nothing. */
  let generation = 0;

  let state: PresenterState = {
    phase: "idle",
    progress: 0,
    settings: readSettings(style, debug),
    revealMs: undefined,
    mainThreadStallMs: undefined,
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

  /** What is left of `unshown` at this moment. */
  function stillUnshown() {
    if (unshown === 0) return 0;

    return unshown * Math.max(0, 1 - (performance.now() - unshownSince) / APPEAR_CATCH_MS);
  }

  function frameAt(progress: number, modal: boolean): Frame {
    const revealed = Math.min(progress, 1);

    if (modal) {
      // A modal closes in place: what is under it never moved, so nothing is revealed.
      return {
        moving: {
          transform: `scale(${1 - revealed * 0.06})`,
          opacity: String(1 - revealed),
        },
        under: { transform: "none" },
        dim: { opacity: "0" },
      };
    }

    if (mode === "shrink") {
      // 0..1 shrinks with the finger, 1..2 is the committed exit.
      const exit = Math.max(progress - 1, 0);
      // Eased so the screen answers the first part of the swipe readily, without a hard stop later.
      const grabbed = 1 - (1 - revealed) ** GRAB_EAGERNESS;
      const fading = stillUnshown();

      return {
        moving: {
          transform: `translate3d(${lean * (grabbed * 4 + exit * 6)}%,0,0) scale(${(1 - grabbed * 0.1 - exit * 0.05) * (1 - fading * 0.06)})`,
          opacity: String((1 - exit) * (1 - fading)),
        },
        under: { transform: "translate3d(0,0,0)" },
        dim: { opacity: String((1 - grabbed) * 0.3) },
      };
    }

    if (mode === "appear") {
      return {
        moving: {
          transform: `scale(${1 - revealed * 0.06})`,
          opacity: String(1 - revealed),
        },
        under: { transform: "translate3d(0,0,0)" },
        dim: { opacity: String((1 - revealed) * 0.3) },
      };
    }

    return {
      moving: {
        transform: `translate3d(${progress * 100}%,0,0)`,
      },
      under: { transform: `translate3d(${(1 - revealed) * -28}%,0,0)` },
      dim: { opacity: String((1 - revealed) * 0.09) },
    };
  }

  function invalidateViewport() {
    viewportChanged = true;
    scheduleGestureFrame();
  }

  // Pointer events and predictive back can deliver several positions before the
  // next paint. The caught Android fade shares the same draw, even at rest.
  function scheduleGestureFrame() {
    if (gestureFrame !== undefined) return;

    gestureFrame = requestAnimationFrame(() => {
      gestureFrame = undefined;

      if (stillUnshown() === 0) unshown = 0;
      apply(state.progress, viewportChanged ? "prepare" : "track");

      if (unshown !== 0) scheduleGestureFrame();
    });
  }

  /** The in-flow screen scrolls with the window. Its overlay layer stays fixed. */
  function isInFlow(element: HTMLElement) {
    return element.dataset.stackScreen?.endsWith(":flow") === true;
  }

  /**
   * Rounds the corners of the screen the Android gesture has grabbed. A clip
   * and not a border radius: the in-flow screen cannot clip its overflow without
   * breaking window scrolling, so the clip is cut to the visible viewport.
   */
  function roundCorners(moving: HTMLElement[], progress: number, prepare: boolean) {
    const grabbed = 1 - (1 - Math.min(progress, 1)) ** GRAB_EAGERNESS;
    const radius = Math.round(Math.min(grabbed * 3, 1) * GRABBED_RADIUS);

    // The radius reaches its maximum early in the swipe.
    if (!prepare && radius === cornerRadius) return;

    cornerRadius = radius;

    for (const element of moving) {
      const offset = isInFlow(element) ? scrollOffset : 0;
      element.style.clipPath =
        radius === 0 ? "" : `inset(${offset}px 0 ${-offset}px 0 round ${radius}px)`;
    }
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
    window.removeEventListener("scroll", invalidateViewport);
    window.removeEventListener("resize", invalidateViewport);

    if (gestureFrame !== undefined) {
      cancelAnimationFrame(gestureFrame);
      gestureFrame = undefined;
    }

    cancelAnimationFrame(stallProbe);
    running.forEach((animation) => animation.cancel());
    running = [];
    playing = undefined;
  }

  /** Where the playing spring is right now, read from the animation's own clock. */
  function playhead() {
    const animation = running[0];

    if (!playing || !animation) return undefined;

    // `currentTime` is null until the animation has started: that is time zero.
    const time = Number(animation.currentTime ?? 0);

    return springAt(playing, Math.min(time / 1000, playing.duration));
  }

  function apply(progress: number, phase: "prepare" | "track" = "prepare") {
    const prepare = phase === "prepare";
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
      // Momentum scrolling can move the viewport under a stationary finger.
      // Refresh the origin and clip together, before writing the new frame.
      if (prepare && !modal) {
        viewportChanged = false;

        if (mode === "shrink" && state.phase === "gesture") {
          window.addEventListener("scroll", invalidateViewport);
          window.addEventListener("resize", invalidateViewport);
        }

        const scales = mode !== "slide";
        scrollOffset = scales ? window.scrollY : 0;
        const centre = scales ? scrollOffset + window.innerHeight / 2 : 0;

        for (const element of moving) {
          if (scales) {
            if (isInFlow(element)) element.style.transformOrigin = `50% ${centre}px`;
            element.style.boxShadow = "0 0 32px rgb(0 0 0 / 0.35)";
          } else if (element.hasAttribute("data-stack-layer")) {
            // Draw the iOS edge once on the fixed layer so it spans the viewport even after scrolling.
            element.style.boxShadow = "0 0 20px rgb(0 0 0 / 0.045)";
          }
        }
      }

      for (const element of moving) Object.assign(element.style, frame.moving);

      // Leave the clip fixed during release so the spring stays composited.
      if (!modal && mode === "shrink") roundCorners(moving, progress, prepare);
    }

    if (prepare || (mode === "slide" && !modal)) {
      for (const element of under) Object.assign(element.style, frame.under);
    }

    if (dim) Object.assign(dim.style, frame.dim);

    return { moving, under, modal, parts };
  }

  function clear() {
    stopAnimations();

    for (const element of elements.values()) {
      element.style.transform = "";
      element.style.transformOrigin = "";
      element.style.opacity = "";
      element.style.boxShadow = "";
      element.style.clipPath = "";
    }

    for (const element of styledParts) {
      element.style.transform = "";
      element.style.opacity = "";
    }

    styledParts.clear();

    if (dim) dim.style.opacity = "0";
  }

  /**
   * Plays a spring as Web Animations. The spring is sampled into keyframes, so
   * it runs on the compositor and keeps going while a screen mounts on the main
   * thread, and it can still be caught: `playhead` knows where it is.
   */
  function animate(spring: Spring, done: () => void) {
    stopAnimations();

    const current = generation;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Reduced motion keeps the outcome and drops the fling: a short, even settle.
    // These are interpolation points. The browser presents the motion at its own cadence.
    const samples = hurried || reducedMotion ? 1 : Math.max(2, Math.ceil(spring.duration * 60));

    const positions = Array.from({ length: samples + 1 }, (_, index) =>
      Math.min(Math.max(springAt(spring, (spring.duration * index) / samples).position, 0), 2),
    );

    positions[0] = spring.from;
    positions[samples] = spring.to;

    const options: KeyframeAnimationOptions = {
      duration: hurried ? 1 : reducedMotion ? 150 : spring.duration * 1000,
      easing: "linear",
      fill: "forwards",
    };

    const { moving, under, modal, parts } = apply(spring.from);

    // Only animate properties that change. In particular, keep the viewport
    // origin out of the keyframes and leave Android's stationary screen alone.
    if (parts && parts.backdrops.length > 0) {
      const frames = positions.map(modalPartFrames);
      const backdrop = frames.map((frame) => frame.backdrop);
      const panel = frames.map((frame) => frame.panel);

      for (const element of parts.backdrops) running.push(element.animate(backdrop, options));

      for (const element of parts.panels) running.push(element.animate(panel, options));
    } else {
      const frames = positions.map((position) => frameAt(position, modal));
      const foreground = frames.map((frame) => frame.moving);

      for (const element of moving) running.push(element.animate(foreground, options));

      if (!modal && mode === "slide") {
        const background = frames.map((frame) => frame.under);

        for (const element of under) running.push(element.animate(background, options));
      }

      if (!modal && dim) {
        const dimming = frames.map((frame) => frame.dim);
        running.push(dim.animate(dimming, options));
      }
    }

    playing = hurried || reducedMotion ? undefined : spring;

    const to = spring.to;

    let lastTick = performance.now();
    let stall = 0;

    const probe = (now: number) => {
      stall = Math.max(stall, now - lastTick);
      lastTick = now;
      stallProbe = requestAnimationFrame(probe);
    };

    if (debug) stallProbe = requestAnimationFrame(probe);

    void Promise.all(running.map((animation) => animation.finished)).then(
      () => {
        if (current !== generation) return;

        cancelAnimationFrame(stallProbe);
        state = {
          ...state,
          progress: to,
          mainThreadStallMs: debug ? Math.round(stall) : undefined,
        };
        done();
      },
      () => {
        // Cancelled: whoever cancelled it owns the next state.
      },
    );
  }

  const presenter = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    getState: () => state,
    // What the stack host asks of its driver.
    isMoving: () => state.phase !== "idle",
    revealsBelow: () => state.phase === "gesture" || state.phase === "settling",
    keepsBelowWarm: () => state.settings.below === "warm",
    /** The layer that darkens the screen underneath while another moves over it. */
    render: (snapshot: StackSnapshot<Router>) => (
      <div
        ref={(element) => {
          dim = element;
        }}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: snapshot.leaving ? 3 : 1,
          background: "black",
          opacity: 0,
          pointerEvents: "none",
        }}
      />
    ),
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
    setSettings: (patch: Partial<PresenterSettings>) => {
      const settings = { ...state.settings, ...patch };
      localStorage.setItem(settingsKey, JSON.stringify(settings));
      set({ settings });
    },

    /**
     * Starts a gesture, or catches whatever is in flight. A screen that is still
     * settling, or still sliding in from a push, can be grabbed where it is: the
     * gesture continues from that position instead of the screen jumping.
     * Returns false when there is nothing to grab.
     */
    begin: (edge: "left" | "right" = "left") => {
      const { top, below } = coordinator.getSnapshot();

      // With an in-screen overlay open, back closes that overlay: there is nothing to peek.
      if (!below || top.currentIndex > top.index) return false;

      if (state.phase === "idle") {
        beganAt = performance.now();
        caughtAt = 0;
        unshown = 0;
        // Android's back gesture starts from either edge; the screen moves away from it.
        lean = edge === "right" ? -1 : 1;
        mode =
          state.settings.style === "android" && top.presentation !== "modal" ? "shrink" : "slide";
        gestureTopId = top.id;
        set({ phase: "gesture", progress: 0, revealMs: undefined });
        apply(0);

        return true;
      }

      // A committed settle is only waiting for the history pop, and a pop is moving
      // a screen that is already gone: neither can be dragged back.
      const catchable = (state.phase === "settling" && !committed) || state.phase === "push";

      if (!catchable) return false;

      const position = Math.max(playhead()?.position ?? state.progress, 0);

      // Past 1 the Android exit is already fading the screen away: too late to grab.
      if (position > 1) return false;

      stopAnimations();

      if (mode === "appear") {
        // Android brings a pushed screen in with a fade. The fade's frames are not something a
        // finger can drag: progress there means "not shown yet", so the screen would hang half
        // transparent for as long as the gesture lasted. The gesture takes the screen as if it
        // had arrived, in the shrink it always uses, and what was left of the fade plays out
        // underneath it.
        mode = "shrink";
        lean = edge === "right" ? -1 : 1;
        beganAt = performance.now();
        unshown = position;
        unshownSince = beganAt;
        caughtAt = 0;
        gestureTopId = top.id;
        set({ phase: "gesture", progress: 0, revealMs: undefined });
        apply(0);
        scheduleGestureFrame();

        return true;
      }

      caughtAt = position;
      gestureTopId = top.id;
      set({ phase: "gesture", progress: position });
      apply(position);

      return true;
    },
    update: (progress: number) => {
      if (state.phase !== "gesture") return;

      const clamped = Math.min(Math.max(caughtAt + progress, 0), 1);

      if (clamped === state.progress) return;

      scheduleGestureFrame();
      set({ progress: clamped });
    },
    /** `velocity` is the gesture's speed at release, in progress per second. */
    end: (commit: boolean, velocity = 0) => {
      if (state.phase !== "gesture") return;

      // The release spring is sampled once, so it cannot carry a fade that is still running.
      unshown = 0;

      const from = state.progress;
      const to = commit ? (mode === "shrink" ? 2 : 1) : 0;
      set({ phase: "settling" });
      animate(
        createSpring(from, to, velocity, commit ? COMMIT_RESPONSE : SNAP_BACK_RESPONSE),
        () => {
          if (commit) {
            const { top, below, moves } = coordinator.getSnapshot();

            // Back no longer removes this screen: a sheet opened over it, an overlay opened
            // inside it, or the stack moved. Back goes to whatever answers it now, and the
            // screen returns to rest instead of waiting for a pop that will not come.
            const removesScreen =
              top.id === gestureTopId &&
              below !== undefined &&
              top.currentIndex === top.index &&
              !isBackTaken();

            if (!removesScreen) {
              clear();
              set({ phase: "idle", progress: 0 });
              coordinator.finishTransition();

              // Unless the stack already moved on its own, which was the Back.
              if (top.id === gestureTopId) coordinator.back();

              return;
            }

            // Hold the final frame until the real history pop lands; `sync` finishes the hand-over.
            committed = true;
            movesAtCommit = moves;
            coordinator.popWithoutTransition();

            return;
          }

          clear();
          set({ phase: "idle", progress: 0 });
          // A push that was caught and then let go still has to be closed out.
          coordinator.finishTransition();
        },
      );
    },

    /** Called before paint whenever the screen below becomes visible. */
    markRevealed: () => {
      if (state.phase !== "gesture") return;

      // The screen below registers its element only once it is shown again, which
      // is after the first gesture frames were applied.
      apply(state.progress);

      if (!debug || state.revealMs !== undefined) return;

      requestAnimationFrame(() => set({ revealMs: Math.round(performance.now() - beganAt) }));
    },

    /** Called before paint after every stack change. */
    sync: () => {
      const { transition, top, moves } = coordinator.getSnapshot();

      if (state.phase === "gesture" || state.phase === "settling") {
        // A gesture, its settle and a committed settle belong to the screen that was on top
        // when the gesture began. A republish that leaves that screen on top, such as the
        // screen below finishing its load, changes nothing for them. See spec/StackMotion.tla.
        if (top.id === gestureTopId) {
          // Unless the pop the gesture committed to was answered and the screen is still
          // here: something else took that Back. The screen comes back to rest.
          if (committed && moves !== movesAtCommit) {
            committed = false;
            clear();
            set({ phase: "idle", progress: 0 });

            // A push the gesture had caught is still open on the stack.
            if (transition) coordinator.finishTransition();
          }

          return;
        }

        if (committed) {
          // The hand-over: the pop the gesture asked for has landed, or another one got there
          // first. Either way the screen is already out of view, so a transition the stack
          // still holds for it is closed out, not played.
          committed = false;
          clear();
          set({ phase: "idle", progress: 0 });

          if (transition) coordinator.finishTransition();

          return;
        }

        // The stack moved under a gesture that had not committed: a pop or a push landed
        // from somewhere else. The gesture is over; what follows is the stack's own change.
        clear();
        state = { ...state, phase: "idle", progress: 0 };
      }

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

      // A push or pop from a tap: Android brings the screen in on top, iOS slides it.
      mode = state.settings.style === "android" ? "appear" : "slide";

      if (transition === "pop") {
        set({ phase: "pop", progress: 0 });
        animate(
          createSpring(0, 1, 0, mode === "appear" ? APPEAR_RESPONSE : TRANSITION_RESPONSE),
          finish,
        );

        return;
      }

      const enter = () =>
        animate(
          createSpring(1, 0, 0, mode === "appear" ? APPEAR_RESPONSE : TRANSITION_RESPONSE),
          finish,
        );

      set({ phase: "push", progress: 1 });

      if (top.presentation !== "modal") {
        // The screen starts moving on the tap, as a native one does. The host mounts it
        // empty and renders its content while it is already on its way in.
        enter();

        return;
      }

      apply(1);

      const current = generation;

      void Promise.race([
        coordinator.whenScreenReady(top),
        new Promise((resolve) => setTimeout(resolve, MODAL_WAIT_LIMIT_MS)),
      ]).then(() => {
        if (current === generation) enter();
      });
    },
  };

  // The host's `driver` prop takes this object as it is.
  return presenter satisfies StackDriver<Router>;
}

export type StackPresenter<Router extends AnyRouter = AnyRouter> = ReturnType<
  typeof createStackPresenter<Router>
>;
