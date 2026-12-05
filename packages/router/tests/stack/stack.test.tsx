import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Outlet, createMemoryHistory, createRootRoute, createRoute, createRouter } from "../../src";
import { StackProvider, createStack } from "../../src/stack";
import type { AnyRouter, RouterHistory } from "../../src";

const routeTree = (() => {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });

  const page = (path: string, label: string) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => <h1>{label}</h1> });

  const itemRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/list/$listId/item/$itemId",
    parent: ({ params }) => ({
      to: "/list/$listId",
      params: { listId: params.listId! },
      search: { tab: "items" },
    }),
    component: () => <h1>Item</h1>,
  });

  const listRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/list/$listId",
    parent: "/",
    component: () => <h1>List</h1>,
  });

  const sheetRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/sheet",
    presentation: "modal",
    parent: "/",
    component: () => <h1>Sheet</h1>,
  });

  return rootRoute.addChildren([
    page("/", "Home"),
    page("/a", "Screen A"),
    page("/b", "Screen B"),
    sheetRoute,
    listRoute,
    itemRoute,
  ]);
})();

function createTestStack(initialPath = "/") {
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  const dispose = vi.fn<(router: AnyRouter) => void>();

  const stack = createStack({
    history,
    createRouter: (entryHistory: RouterHistory) => {
      const router = createRouter({ routeTree, history: entryHistory });
      const original = router.dispose.bind(router);
      router.dispose = () => {
        dispose(router);
        original();
      };

      return router;
    },
  });

  return { history, stack, dispose };
}

/** History moves and the timers behind them settle within a few turns of the event loop. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("createStack", () => {
  it("starts with the current location as its only entry", () => {
    const { stack } = createTestStack("/a");
    const snapshot = stack.getSnapshot();

    expect(snapshot.top.location.pathname).toBe("/a");
    expect(snapshot.base).toBe(snapshot.top);
    expect(snapshot.below).toBeUndefined();
    expect(snapshot.transition).toBeUndefined();
  });

  it("puts a pushed screen on top and keeps the previous one alive below it", async () => {
    const { history, stack } = createTestStack();
    const home = stack.getSnapshot().top;

    history.push("/a");
    await settle();

    const snapshot = stack.getSnapshot();

    expect(snapshot.top.location.pathname).toBe("/a");
    expect(snapshot.top).not.toBe(home);
    expect(snapshot.below).toBe(home);
    expect(snapshot.transition).toBe("push");

    stack.finishTransition();

    expect(stack.getSnapshot().transition).toBeUndefined();
  });

  it("returns to the same entry, with the same router, on back", async () => {
    const { history, stack, dispose } = createTestStack();
    const home = stack.getSnapshot().top;

    history.push("/a");
    await settle();
    stack.finishTransition();
    const screenA = stack.getSnapshot().top;

    history.back();
    await settle();

    const snapshot = stack.getSnapshot();

    expect(snapshot.top).toBe(home);
    expect(snapshot.top.router).toBe(home.router);
    expect(snapshot.leaving).toBe(screenA);
    expect(snapshot.transition).toBe("pop");
    // Still on screen while it animates out.
    expect(dispose).not.toHaveBeenCalledWith(screenA.router);

    stack.finishTransition();
    await settle();

    expect(stack.getSnapshot().leaving).toBeUndefined();
    expect(dispose).toHaveBeenCalledWith(screenA.router);
    expect(dispose).not.toHaveBeenCalledWith(home.router);
  });

  it("skips the pop transition when a gesture already animated it", async () => {
    const { history, stack } = createTestStack();

    history.push("/a");
    await settle();
    stack.finishTransition();

    stack.popWithoutTransition();
    await settle();

    const snapshot = stack.getSnapshot();

    expect(snapshot.top.location.pathname).toBe("/");
    expect(snapshot.leaving).toBeUndefined();
    expect(snapshot.transition).toBeUndefined();
  });

  it("keeps a push to the same pathname inside the entry", async () => {
    const { history, stack } = createTestStack("/a");
    const screenA = stack.getSnapshot().top;

    history.push("/a?overlay=calculator");
    await settle();

    const snapshot = stack.getSnapshot();

    expect(snapshot.top).toBe(screenA);
    expect(snapshot.top.currentIndex).toBe(screenA.index + 1);
    expect(snapshot.top.location.search).toBe("?overlay=calculator");
    expect(snapshot.transition).toBeUndefined();

    history.back();
    await settle();

    expect(stack.getSnapshot().top).toBe(screenA);
    expect(stack.getSnapshot().top.currentIndex).toBe(screenA.index);
  });

  it("lets the app decide what counts as the same screen", async () => {
    const history = createMemoryHistory({ initialEntries: ["/a"] });

    const stack = createStack({
      history,
      createRouter: (entryHistory: RouterHistory) =>
        createRouter({ routeTree, history: entryHistory }),
      isSameScreen: () => false,
    });

    const first = stack.getSnapshot().top;

    history.push("/a?overlay=calculator");
    await settle();

    expect(stack.getSnapshot().top).not.toBe(first);
  });

  it("presents a modal route over the screen below, which stays the base", async () => {
    const { history, stack } = createTestStack("/a");
    const screenA = stack.getSnapshot().top;

    history.push("/sheet");
    await settle();

    const snapshot = stack.getSnapshot();

    expect(snapshot.top.presentation).toBe("modal");
    expect(snapshot.below).toBe(screenA);
    expect(snapshot.base).toBe(screenA);
  });

  it("keeps the screen under a modal base alive", async () => {
    const { history, stack } = createTestStack();
    const home = stack.getSnapshot().top;

    history.push("/a");
    await settle();
    stack.finishTransition();
    history.push("/sheet");
    await settle();

    expect(stack.getSnapshot().kept).toBe(home);
  });

  it("mounts the declared parent under a modal opened directly", () => {
    const { stack } = createTestStack("/sheet");
    const snapshot = stack.getSnapshot();

    expect(snapshot.top.presentation).toBe("modal");
    expect(snapshot.below?.synthetic).toBe(true);
    expect(snapshot.below?.location.pathname).toBe("/");
    expect(snapshot.base).toBe(snapshot.below);
  });

  it("hands the history entry to the parent when a deep-linked modal closes", async () => {
    const { history, stack } = createTestStack("/sheet");
    const backdrop = stack.getSnapshot().below;

    stack.popWithoutTransition();
    await settle();

    const snapshot = stack.getSnapshot();

    expect(snapshot.top).toBe(backdrop);
    expect(snapshot.top.synthetic).toBe(false);
    expect(history.location.pathname).toBe("/");
  });

  it("mounts the parent under a screen opened with no history behind it", () => {
    const { stack } = createTestStack("/list/7/item/3");
    const snapshot = stack.getSnapshot();

    expect(snapshot.below?.synthetic).toBe(true);
    expect(snapshot.below?.location.href).toBe("/list/7?tab=items");
    expect(snapshot.base).toBe(snapshot.top);
    expect(stack.canGoBack()).toBe(true);
  });

  it("goes back up the chain of parents, one screen at a time, then has nowhere to go", async () => {
    const { history, stack } = createTestStack("/list/7/item/3");
    const list = stack.getSnapshot().below;

    stack.getSnapshot().top.router.back();
    await settle();

    expect(stack.getSnapshot().top).toBe(list);
    expect(stack.getSnapshot().transition).toBe("pop");
    expect(history.location.href).toBe("/list/7?tab=items");
    expect(history.location.state.__TSR_index).toBe(0);
    stack.finishTransition();

    const home = stack.getSnapshot().below;
    expect(home?.location.pathname).toBe("/");

    stack.back();
    await settle();

    expect(stack.getSnapshot().top).toBe(home);
    expect(stack.getSnapshot().below).toBeUndefined();
    expect(stack.canGoBack()).toBe(false);
  });

  it("prefers the history behind a screen over its parent", async () => {
    const { history, stack } = createTestStack("/a");
    const first = stack.getSnapshot().top;

    history.push("/list/7");
    await settle();

    expect(stack.getSnapshot().below).toBe(first);

    stack.getSnapshot().top.router.back();
    await settle();

    expect(stack.getSnapshot().top).toBe(first);
  });

  it("drops a mounted parent when the screen is replaced by one with another parent", async () => {
    const { history, stack } = createTestStack("/list/7/item/3");

    expect(stack.getSnapshot().below?.location.pathname).toBe("/list/7");

    // Not its parent: a different screen altogether, which has no parent of its own.
    history.replace("/a");
    await settle();

    expect(stack.getSnapshot().top.location.pathname).toBe("/a");
    expect(stack.getSnapshot().below).toBeUndefined();
    expect(stack.canGoBack()).toBe(false);
  });

  it("does not let a screen that was left go back for the screen on top", async () => {
    const { history, stack } = createTestStack("/");

    history.push("/a");
    await settle();
    const left = stack.getSnapshot().top;
    history.push("/b");
    await settle();

    // Work that finishes late in the screen below asks to go back.
    left.history.go(-1);
    left.router.back();
    await settle();

    expect(stack.getSnapshot().top.location.pathname).toBe("/b");
    expect(history.location.state.__TSR_index).toBe(2);
  });

  it("keeps working when the session storage cannot be written", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    try {
      const { history, stack } = createTestStack("/");

      history.push("/a");
      await settle();

      expect(stack.getSnapshot().top.location.pathname).toBe("/a");
      expect(stack.getSnapshot().below?.location.pathname).toBe("/");
    } finally {
      setItem.mockRestore();
    }
  });

  it("counts the history events it answers, for a driver waiting on one", async () => {
    const { history, stack } = createTestStack("/");
    const before = stack.getSnapshot().moves;

    history.push("/a");
    await settle();
    stack.finishTransition();

    expect(stack.getSnapshot().moves).toBe(before + 1);
  });

  it("retargets a screen that navigates while it is not on top", async () => {
    const { history, stack } = createTestStack();
    const home = stack.getSnapshot().top;

    history.push("/a");
    await settle();
    stack.finishTransition();

    await home.router.navigate({ to: "/b" });
    await settle();

    const snapshot = stack.getSnapshot();

    // The user still sees screen A, at screen A's URL.
    expect(snapshot.top.location.pathname).toBe("/a");
    expect(history.location.pathname).toBe("/a");
    expect(snapshot.below).toBe(home);
    expect(home.location.pathname).toBe("/b");

    history.back();
    await settle();

    // The browser URL catches up once the retargeted entry is on top again.
    expect(stack.getSnapshot().top).toBe(home);
    expect(history.location.pathname).toBe("/b");
  });

  it("goes back to the screen below when the top screen is replaced by it", async () => {
    const { history, stack } = createTestStack("/");
    const home = stack.getSnapshot().top;

    history.push("/a");
    await settle();
    const left = stack.getSnapshot().top;
    const navigated = left.router.navigate({ to: "/", replace: true });
    await settle();

    const snapshot = stack.getSnapshot();
    expect(snapshot.top).toBe(home);
    expect(snapshot.below).toBeUndefined();
    expect(snapshot.transition).toBeUndefined();
    // The replaced screen never shows the screen below in its own place.
    expect(left.location.pathname).toBe("/a");
    expect(history.location.state.__TSR_index).toBe(0);
    await expect(navigated).resolves.toBeUndefined();

    // The position left ahead belongs to the same screen now.
    history.forward();
    await settle();
    expect(stack.getSnapshot().top).toBe(home);
    expect(stack.getSnapshot().below).toBeUndefined();
  });

  it("gives the screen below the location it was replaced with", async () => {
    const { history, stack } = createTestStack("/list/7?tab=items");
    const list = stack.getSnapshot().top;

    history.push("/a");
    await settle();
    history.replace("/list/7?tab=people");
    await settle();

    expect(stack.getSnapshot().top).toBe(list);
    expect(stack.getSnapshot().below?.synthetic).toBe(true);
    expect(history.location.href).toBe("/list/7?tab=people");
    expect(history.location.state.__TSR_index).toBe(0);
  });

  it("goes back once when the top screen is replaced by the one below twice", async () => {
    const { history, stack } = createTestStack("/a");

    history.push("/b");
    await settle();
    history.push("/a");
    await settle();
    history.replace("/b");
    history.replace("/b");
    await settle();

    expect(stack.getSnapshot().top.location.pathname).toBe("/b");
    expect(history.location.state.__TSR_index).toBe(1);
  });

  it("keeps a replace to a different location than the one below in place", async () => {
    const { history, stack } = createTestStack("/");

    history.push("/a");
    await settle();
    history.replace("/b");
    await settle();

    expect(stack.getSnapshot().top.location.pathname).toBe("/b");
    expect(stack.getSnapshot().below?.location.pathname).toBe("/");
  });

  it("recreates the entry below from the persisted locations after a reload", async () => {
    const first = createTestStack();

    first.history.push("/a");
    await settle();
    first.stack.destroy();

    // A reload: a new stack over the same history position and session storage.
    const stack = createStack({
      history: first.history,
      createRouter: (entryHistory: RouterHistory) =>
        createRouter({ routeTree, history: entryHistory }),
    });

    expect(stack.getSnapshot().top.location.pathname).toBe("/a");
    expect(stack.getSnapshot().below?.location.pathname).toBe("/");
  });
});

describe("StackProvider", () => {
  it("swaps screens at once without a driver, and keeps the one below mounted", async () => {
    const { history, stack } = createTestStack();

    render(<StackProvider stack={stack} />);
    expect(await screen.findByText("Home")).toBeDefined();

    await act(async () => {
      history.push("/a");
      await settle();
    });

    expect(await screen.findByText("Screen A")).toBeDefined();
    expect(stack.getSnapshot().transition).toBeUndefined();
    // Kept alive, hidden: still in the document, so its state and scroll survive.
    expect(screen.getByText("Home")).toBeDefined();

    await act(async () => {
      history.back();
      await settle();
    });

    expect(stack.getSnapshot().top.location.pathname).toBe("/");
    expect(stack.getSnapshot().leaving).toBeUndefined();
    expect(screen.queryByText("Screen A")).toBeNull();
  });

  it("gives a driver the elements of each entry and syncs it on every change", async () => {
    const { history, stack } = createTestStack();
    const registered = new Map<string, HTMLElement | null>();
    const sync = vi.fn<() => void>();

    render(
      <StackProvider
        stack={stack}
        driver={{
          sync,
          register: (id, part, element) => registered.set(`${id}:${part}`, element),
          markRevealed: () => {},
          subscribe: () => () => {},
          isMoving: () => false,
          revealsBelow: () => false,
          keepsBelowWarm: () => false,
        }}
      />,
    );
    await screen.findByText("Home");

    const home = stack.getSnapshot().top;

    expect(registered.get(`${home.id}:screen`)).toBeInstanceOf(HTMLElement);
    expect(registered.get(`${home.id}:layer`)).toBeInstanceOf(HTMLElement);

    sync.mockClear();
    await act(async () => {
      history.push("/a");
      await settle();
    });

    expect(sync).toHaveBeenCalled();
    // The driver, not the host, ends the transition.
    expect(stack.getSnapshot().transition).toBe("push");
  });
});
