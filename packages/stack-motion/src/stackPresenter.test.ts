// @vitest-environment jsdom
//
// The presenter against a real stack. The cases follow spec/StackMotion.tla: each one is an
// order of events the model checks, replayed against the code.

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from "@trizum/router";
import { createStack } from "@trizum/router/stack";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { createStackPresenter, type TransitionStyle } from "./stackPresenter.js";

/** The Web Animations the presenter started, finished by the test when it chooses. */
let animations: {
  finish: () => void;
  cancel: () => void;
  frames: Keyframe[];
  currentTime: number;
}[] = [];

function finishAnimations() {
  const started = animations;
  animations = [];
  started.forEach((animation) => animation.finish());

  // The presenter acts on `finished` a few microtasks later.
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  sessionStorage.clear();
  animations = [];

  // jsdom has neither Web Animations nor media queries.
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: (frames: Keyframe[]) => {
      let settle: { finish: () => void; cancel: () => void } | undefined;

      const finished = new Promise<void>((resolve, reject) => {
        settle = { finish: resolve, cancel: () => reject(new Error("cancelled")) };
      });

      finished.catch(() => {});

      const animation = {
        frames,
        finished,
        currentTime: 0,
        finish: () => settle?.finish(),
        cancel: () => settle?.cancel(),
      };

      animations.push(animation);

      return animation;
    },
  });

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false }),
  });
});

afterEach(() => {
  animations.forEach((animation) => animation.cancel());
  vi.restoreAllMocks();
});

const rootRoute = createRootRoute();

const routeTree = rootRoute.addChildren([
  createRoute({ getParentRoute: () => rootRoute, path: "/" }),
  createRoute({ getParentRoute: () => rootRoute, path: "/party" }),
  createRoute({ getParentRoute: () => rootRoute, path: "/expense" }),
]);

/** History moves land within a few turns of the event loop. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 20));

function setUp(style: TransitionStyle) {
  const history = createMemoryHistory({ initialEntries: ["/"] });

  const stack = createStack({
    history,
    createRouter: (entryHistory: RouterHistory) =>
      createRouter({ routeTree, history: entryHistory }),
  });

  /** A pop the presenter asked for, held back so the test decides when it lands. */
  let heldPop: (() => void) | undefined;
  let popsAsked = 0;
  let backsAsked = 0;
  let backTaken = false;

  const presenter = createStackPresenter(
    {
      getSnapshot: stack.getSnapshot,
      finishTransition: stack.finishTransition,
      whenScreenReady: () => Promise.resolve(),
      back: () => {
        backsAsked++;
      },
      popWithoutTransition: () => {
        popsAsked++;
        heldPop = stack.popWithoutTransition;
      },
    },
    { style, debug: false, isBackTaken: () => backTaken },
  );

  const screens = new Map<number, HTMLElement>();

  // What the stack host does: hand over each screen's element, then sync before paint.
  function render() {
    const { top, below, leaving } = stack.getSnapshot();

    for (const entry of [top, below, leaving]) {
      if (!entry || screens.has(entry.id)) continue;

      const element = document.createElement("div");
      screens.set(entry.id, element);
      presenter.register(entry.id, "screen", element);
    }

    presenter.sync();
  }

  stack.subscribe(render);
  render();

  return {
    history,
    stack,
    presenter,
    render,
    screenOf: (id: number) => screens.get(id),
    popsAsked: () => popsAsked,
    backsAsked: () => backsAsked,
    /** Something outside the stack, such as an open sheet, answers Back from now on. */
    takeBack: () => {
      backTaken = true;
    },
    landHeldPop: async () => {
      heldPop?.();
      heldPop = undefined;
      await landed();
    },
    /** Opens a second screen and lets its push finish. */
    openParty: async () => {
      history.push("/party");
      await landed();
      // The push waits a moment for the new screen before it animates.
      await new Promise((resolve) => setTimeout(resolve, 150));
      await finishAnimations();
    },
  };
}

describe("gesture frames", () => {
  test("casts one iOS edge shadow on the fixed layer and clears it on cancel", async () => {
    const app = setUp("ios");
    await app.openParty();
    const { id } = app.stack.getSnapshot().top;
    const layer = document.createElement("div");
    layer.dataset.stackLayer = String(id);
    app.presenter.register(id, "layer", layer);

    app.presenter.begin();
    app.presenter.update(0.45);
    await new Promise(requestAnimationFrame);

    expect(layer.style.boxShadow).not.toBe("");
    expect(app.screenOf(id)?.style.boxShadow).toBe("");

    app.presenter.end(false);
    await finishAnimations();
    expect(layer.style.boxShadow).toBe("");
  });

  test("draws the latest iOS position once and releases from a move before the next paint", async () => {
    const app = setUp("ios");
    await app.openParty();
    const screen = app.screenOf(app.stack.getSnapshot().top.id)!;
    const request = vi.spyOn(window, "requestAnimationFrame");

    app.presenter.begin();
    app.presenter.update(0.1);
    app.presenter.update(0.5);
    app.presenter.update(0.25);

    expect(request).toHaveBeenCalledTimes(1);
    await new Promise(requestAnimationFrame);
    expect(screen.style.transform).toContain("25%");

    app.presenter.update(0.4);
    app.presenter.end(false);
    expect(animations[0]?.frames[0]).toEqual({ transform: "translate3d(40%,0,0)" });

    // A re-grab takes the spring's position. No queued drag can write over it.
    animations[0]!.currentTime = 80;
    expect(app.presenter.begin()).toBe(true);
    const caught = screen.style.transform;
    expect(app.presenter.getState().progress).toBeLessThan(0.4);
    await new Promise(requestAnimationFrame);
    expect(screen.style.transform).toBe(caught);
    app.presenter.end(false);
    await finishAnimations();
  });

  test("refreshes the Android origin and clip together when the viewport moves", async () => {
    const app = setUp("android");
    await app.openParty();
    const screen = app.screenOf(app.stack.getSnapshot().top.id)!;
    screen.dataset.stackScreen = "2:flow";
    const scroll = vi.spyOn(window, "scrollY", "get").mockReturnValue(320);
    const request = vi.spyOn(window, "requestAnimationFrame");

    app.presenter.begin("right");
    expect(screen.style.transformOrigin).toBe(`50% ${320 + window.innerHeight / 2}px`);
    scroll.mockClear();
    app.presenter.update(0.1);
    app.presenter.update(0.5);
    expect(request).toHaveBeenCalledTimes(1);
    await new Promise(requestAnimationFrame);
    expect(scroll).not.toHaveBeenCalled();
    expect(screen.style.transform).toContain("translate3d(-3.75%");
    expect(screen.style.clipPath).toContain("inset(320px");

    scroll.mockReturnValue(480);
    window.dispatchEvent(new Event("scroll"));
    await new Promise(requestAnimationFrame);
    expect(screen.style.transformOrigin).toBe(`50% ${480 + window.innerHeight / 2}px`);
    expect(screen.style.clipPath).toContain("inset(480px 0 -480px");

    scroll.mockClear();
    app.presenter.update(0.6);
    await new Promise(requestAnimationFrame);
    expect(scroll).not.toHaveBeenCalled();

    vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
    request.mockClear();
    window.dispatchEvent(new Event("resize"));
    app.presenter.update(0.7);
    expect(request).toHaveBeenCalledTimes(1);
    await new Promise(requestAnimationFrame);
    expect(screen.style.transformOrigin).toBe("50% 780px");

    request.mockClear();
    app.presenter.end(false);
    window.dispatchEvent(new Event("scroll"));
    expect(request).not.toHaveBeenCalled();
    expect(animations).toHaveLength(1);
    expect(animations[0]?.frames[0]).not.toHaveProperty("transformOrigin");
    await finishAnimations();
    expect(screen.style.clipPath).toBe("");
  });
});

describe("a back gesture on an idle stack", () => {
  test("commits by asking the stack for one pop, and hands over when it lands", async () => {
    const app = setUp("ios");
    await app.openParty();
    const party = app.stack.getSnapshot().top;

    expect(app.presenter.begin()).toBe(true);
    app.presenter.update(0.6);
    app.presenter.end(true);
    await finishAnimations();

    expect(app.popsAsked()).toBe(1);
    // Holding the last frame, moved aside, until the pop lands.
    expect(app.presenter.getState().phase).toBe("settling");
    expect(app.screenOf(party.id)?.style.transform).toContain("translate3d");

    await app.landHeldPop();

    expect(app.stack.getSnapshot().top.location.pathname).toBe("/");
    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.stack.getSnapshot().leaving).toBeUndefined();
  });

  test("returns to rest when it is let go, without popping", async () => {
    const app = setUp("ios");
    await app.openParty();
    const party = app.stack.getSnapshot().top;

    app.presenter.begin();
    app.presenter.update(0.3);
    app.presenter.end(false);
    await finishAnimations();

    expect(app.popsAsked()).toBe(0);
    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.screenOf(party.id)?.style.transform).toBe("");
    expect(app.stack.getSnapshot().top).toBe(party);
  });
});

describe("a committed gesture waiting for its pop", () => {
  test("holds its last frame when the stack republishes without moving", async () => {
    const app = setUp("ios");
    await app.openParty();
    const party = app.stack.getSnapshot().top;

    app.presenter.begin();
    app.presenter.update(0.6);
    app.presenter.end(true);
    await finishAnimations();

    // The screen below finishing its load republishes the stack: same top, nothing moved.
    app.render();

    // Not cleared: clearing would show the screen again before it is gone.
    expect(app.presenter.getState().phase).toBe("settling");
    expect(app.screenOf(party.id)?.style.transform).toContain("translate3d");

    await app.landHeldPop();

    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.screenOf(party.id)?.style.transform).toBe("");
  });
});

describe("a committed gesture whose Back does not remove the screen", () => {
  test("goes back without waiting for a pop when a sheet opened during the gesture", async () => {
    const app = setUp("ios");
    await app.openParty();
    const party = app.stack.getSnapshot().top;

    app.presenter.begin();
    app.presenter.update(0.6);
    app.takeBack();
    app.presenter.end(true);
    await finishAnimations();

    // Back went to the sheet, and the screen is back at rest, free for the next gesture.
    expect(app.backsAsked()).toBe(1);
    expect(app.popsAsked()).toBe(0);
    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.screenOf(party.id)?.style.transform).toBe("");
    expect(app.presenter.begin()).toBe(true);
  });

  test("returns to rest when the pop it asked for is answered inside the screen", async () => {
    const app = setUp("ios");
    await app.openParty();
    const party = app.stack.getSnapshot().top;

    app.presenter.begin();
    app.presenter.update(0.6);
    app.presenter.end(true);
    await finishAnimations();

    expect(app.presenter.getState().phase).toBe("settling");

    // History moved, but the screen is still on top: an overlay in its URL took the Back.
    app.history.replace("/party?overlay=closed");
    await landed();

    expect(app.stack.getSnapshot().top).toBe(party);
    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.screenOf(party.id)?.style.transform).toBe("");
  });
});

describe("a pop that lands under a gesture", () => {
  test("ends the gesture, so letting go afterwards does not pop a second time", async () => {
    const app = setUp("ios");
    await app.openParty();

    app.presenter.begin();
    app.presenter.update(0.4);

    // A Back from somewhere else, such as a button tapped just before the swipe.
    app.history.back();
    await landed();

    expect(app.stack.getSnapshot().top.location.pathname).toBe("/");
    expect(app.presenter.getState().phase).toBe("pop");

    app.presenter.end(true);
    await finishAnimations();

    expect(app.popsAsked()).toBe(0);
    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.stack.getSnapshot().leaving).toBeUndefined();
    expect(app.stack.getSnapshot().transition).toBeUndefined();
  });
});

describe("a gesture that catches a screen while it is still appearing", () => {
  test("on Android, shrinks it from rest and lets the fade finish underneath", async () => {
    const app = setUp("android");

    app.history.push("/party");
    await landed();
    const party = app.stack.getSnapshot().top;

    expect(app.presenter.getState().phase).toBe("push");
    // Not shown yet: the push parks the new screen until it has content.
    expect(app.screenOf(party.id)?.style.opacity).toBe("0");

    expect(app.presenter.begin("left")).toBe(true);

    expect(app.presenter.getState()).toMatchObject({ phase: "gesture", progress: 0 });
    // The shrink's frame, which moves the screen sideways; the fade only scales it.
    expect(app.screenOf(party.id)?.style.transform).toContain("translate3d");

    // Long enough for what was left of the fade to play out.
    await new Promise((resolve) => setTimeout(resolve, 200));
    app.presenter.update(0.5);

    expect(app.screenOf(party.id)?.style.opacity).toBe("1");
    expect(app.presenter.getState().progress).toBe(0.5);
  });

  test("closes out the push when the gesture is let go", async () => {
    const app = setUp("android");

    app.history.push("/party");
    await landed();

    app.presenter.begin("left");
    app.presenter.update(0.2);
    app.presenter.end(false);
    await finishAnimations();

    expect(app.presenter.getState().phase).toBe("idle");
    expect(app.stack.getSnapshot().transition).toBeUndefined();
    expect(app.stack.getSnapshot().top.location.pathname).toBe("/party");
  });
});
