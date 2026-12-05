import { beforeEach, describe, expect, it, vi } from "vitest";
import { Outlet, createMemoryHistory, createRootRoute, createRoute, createRouter } from "../../src";
import { createStack } from "../../src/stack";
import type { AnyRouter, RouterHistory } from "../../src";

// A list of lists, a list beside it, and an item of that list beside the list.
const routeTree = (() => {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });

  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    presentation: "list",
    component: () => <h1>Home</h1>,
  });

  const listRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/list/$listId",
    presentation: "detail",
    parent: "/",
    component: () => <h1>List</h1>,
  });

  const itemRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/list/$listId/item/$itemId",
    presentation: "detail",
    parent: ({ params }) => ({ to: "/list/$listId", params: { listId: params.listId! } }),
    component: () => <h1>Item</h1>,
  });

  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    parent: "/",
    component: () => <h1>Settings</h1>,
  });

  const sheetRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/sheet",
    presentation: "modal",
    parent: "/",
    component: () => <h1>Sheet</h1>,
  });

  return rootRoute.addChildren([homeRoute, listRoute, itemRoute, settingsRoute, sheetRoute]);
})();

function createTestStack(initialPath = "/", columns = 1) {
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

  stack.setColumns(columns);

  /** Pushes a screen and lets its transition end, as a host without a driver does. */
  const open = async (path: string) => {
    history.push(path);
    await settle();
    stack.finishTransition();

    return stack.getSnapshot().top;
  };

  const panePaths = () => stack.getSnapshot().panes.map((pane) => pane.location.pathname);
  const historyIndex = () => history.location.state.__TSR_index;

  return { history, stack, dispose, open, panePaths, historyIndex };
}

/** History moves and the timers behind them settle within a few turns of the event loop. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  sessionStorage.clear();
});

describe("snapshot.panes", () => {
  it("is empty with one column, whatever is open", async () => {
    const { stack, open, panePaths } = createTestStack("/");

    expect(panePaths()).toEqual([]);

    await open("/list/1");
    await open("/list/1/item/1");

    expect(panePaths()).toEqual([]);
    expect(stack.getSnapshot().below?.location.pathname).toBe("/list/1");
  });

  it("shows a detail beside the screen it was opened from with two columns", async () => {
    const { stack, open, panePaths } = createTestStack("/", 2);
    const home = stack.getSnapshot().top;

    // A list has nothing beside it: the host fills the rest with its placeholder.
    expect(panePaths()).toEqual([]);
    expect(stack.getSnapshot().base.presentation).toBe("list");

    const list = await open("/list/1");

    expect(stack.getSnapshot().panes).toEqual([home]);
    expect(stack.getSnapshot().base).toBe(list);

    await open("/list/1/item/1");

    // Only the nearest screen fits: the list of lists is no longer shown.
    expect(stack.getSnapshot().panes).toEqual([list]);
  });

  it("shows the two screens a detail was reached through with three columns", async () => {
    const { stack, open } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    expect(stack.getSnapshot().panes).toEqual([home]);

    await open("/list/1/item/1");

    expect(stack.getSnapshot().panes).toEqual([home, list]);
  });

  it("follows the number of columns as the window changes", async () => {
    const { stack, open, panePaths } = createTestStack("/", 3);

    await open("/list/1");
    const item = await open("/list/1/item/1");

    stack.setColumns(2);
    expect(panePaths()).toEqual(["/list/1"]);

    stack.setColumns(1);
    expect(panePaths()).toEqual([]);

    stack.setColumns(3);
    expect(panePaths()).toEqual(["/", "/list/1"]);
    // The current screen is the same one throughout.
    expect(stack.getSnapshot().top).toBe(item);
  });

  it("keeps the routers of its panes, and lets go of one that no longer fits", async () => {
    const { stack, open, dispose } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    await open("/list/1/item/1");
    await settle();

    expect(dispose).not.toHaveBeenCalled();

    stack.setColumns(1);
    await settle();

    // The list is still the screen below; the list of lists is two screens down.
    expect(dispose).toHaveBeenCalledWith(home.router);
    expect(dispose).not.toHaveBeenCalledWith(list.router);
  });

  it("keeps the pane the screen below will have again, so Back finds it as it was", async () => {
    const { history, stack, open, dispose } = createTestStack("/", 2);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    await open("/list/1/item/1");
    await settle();

    // Out of sight with two columns, but what is beside the list once the item is left.
    expect(stack.getSnapshot().panes).toEqual([list]);
    expect(stack.getSnapshot().keptPanes).toEqual([home]);
    expect(dispose).not.toHaveBeenCalled();

    history.back();
    await settle();
    stack.finishTransition();

    expect(stack.getSnapshot().panes).toEqual([home]);
    expect(stack.getSnapshot().keptPanes).toEqual([]);
  });

  it("keeps the panes under a screen that takes the whole window", async () => {
    const { stack, open, dispose } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    await open("/list/1/item/1");
    await open("/settings");
    await settle();

    expect(stack.getSnapshot().panes).toEqual([]);
    expect(stack.getSnapshot().keptPanes).toEqual([home, list]);
    expect(dispose).not.toHaveBeenCalled();
  });

  it("shows nothing beside a plain screen, and the panes again once it is left", async () => {
    const { history, open, panePaths } = createTestStack("/", 3);

    await open("/list/1");
    await open("/settings");

    expect(panePaths()).toEqual([]);

    history.back();
    await settle();

    expect(panePaths()).toEqual(["/"]);
  });

  it("keeps the panes of the screen a modal is over", async () => {
    const { stack, open, panePaths } = createTestStack("/", 3);

    await open("/list/1");
    const item = await open("/list/1/item/1");

    await open("/sheet");

    expect(stack.getSnapshot().base).toBe(item);
    expect(panePaths()).toEqual(["/", "/list/1"]);
  });

  it("shows a detail beside its parent only, not beside any screen it was opened from", async () => {
    const { open, panePaths } = createTestStack("/", 3);

    await open("/list/1");
    await open("/list/1/item/1");
    // Another list, opened from an item of the first: the item is not what it belongs beside.
    await open("/list/2");

    expect(panePaths()).toEqual([]);
  });

  it("mounts the parents of a screen opened with no history behind it as its panes", () => {
    const { stack, panePaths } = createTestStack("/list/7/item/3", 3);

    expect(panePaths()).toEqual(["/", "/list/7"]);
    expect(stack.getSnapshot().panes.every((pane) => pane.synthetic)).toBe(true);
  });
});

describe("navigating from a pane", () => {
  it("opens a screen in place of the one beside the pane", async () => {
    const { stack, open, panePaths, historyIndex, dispose } = createTestStack("/", 2);
    const list = await open("/list/1");
    const item = await open("/list/1/item/1");

    void list.router.navigate({ to: "/list/1/item/2" });
    await settle();

    const snapshot = stack.getSnapshot();

    // The other item took the history position of the open one: nothing was added.
    expect(snapshot.top.location.pathname).toBe("/list/1/item/2");
    expect(historyIndex()).toBe(2);
    expect(snapshot.panes).toEqual([list]);
    expect(panePaths()).toEqual(["/list/1"]);
    // It is a screen of its own, not the open one moved on with the state it had.
    expect(snapshot.top).not.toBe(item);
    expect(snapshot.transition).toBeUndefined();
    expect(dispose).toHaveBeenCalledWith(item.router);
  });

  it("changes nothing when the pane asks for the screen already beside it", async () => {
    const { stack, open, historyIndex } = createTestStack("/", 2);
    const list = await open("/list/1");
    const item = await open("/list/1/item/1");

    void list.router.navigate({ to: "/list/1/item/1" });
    await settle();

    expect(stack.getSnapshot().top).toBe(item);
    expect(historyIndex()).toBe(2);
  });

  it("only drops what was opened from the screen beside it when asked for that screen", async () => {
    const { stack, open, historyIndex } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    await open("/list/1/item/1");

    void home.router.navigate({ to: "/list/1" });
    await settle();
    stack.finishTransition();

    expect(stack.getSnapshot().top).toBe(list);
    expect(historyIndex()).toBe(1);
  });

  it("drops every screen to the right of the pane before opening", async () => {
    const { stack, open, historyIndex } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    await open("/list/1/item/1");

    void home.router.navigate({ to: "/list/2" });
    await settle();

    const snapshot = stack.getSnapshot();

    // The item of the first list is gone with it, and so is the first list.
    expect(snapshot.top).not.toBe(list);
    expect(snapshot.top.location.pathname).toBe("/list/2");
    expect(historyIndex()).toBe(1);
    expect(snapshot.panes).toEqual([home]);
    expect(snapshot.leaving).toBeUndefined();
  });

  it("leaves the pane itself where it was", async () => {
    const { stack, open } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;

    await open("/list/1");

    void home.router.navigate({ to: "/list/2" });
    await settle();

    expect(home.location.pathname).toBe("/");
    expect(home.retargeted).toBe(false);
    expect(stack.getSnapshot().panes).toEqual([home]);
  });

  it("opens a plain screen over every screen shown, and comes back to them", async () => {
    const { history, stack, open, panePaths, historyIndex } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");
    const item = await open("/list/1/item/1");

    void home.router.navigate({ to: "/settings" });
    await settle();
    stack.finishTransition();

    // Pushed over the item, not put in place of the list: nothing shown was lost.
    expect(stack.getSnapshot().top.location.pathname).toBe("/settings");
    expect(stack.getSnapshot().below).toBe(item);
    expect(panePaths()).toEqual([]);
    expect(historyIndex()).toBe(3);

    history.back();
    await settle();
    stack.finishTransition();

    expect(stack.getSnapshot().top).toBe(item);
    expect(stack.getSnapshot().panes[1]).toBe(list);
    expect(panePaths()).toEqual(["/", "/list/1"]);
  });

  it("opens a modal from a pane over the current screen", async () => {
    const { stack, open, panePaths, historyIndex } = createTestStack("/", 3);
    const list = await open("/list/1");
    const item = await open("/list/1/item/1");

    void list.router.navigate({ to: "/sheet" });
    await settle();

    expect(stack.getSnapshot().top.presentation).toBe("modal");
    expect(stack.getSnapshot().base).toBe(item);
    expect(panePaths()).toEqual(["/", "/list/1"]);
    expect(historyIndex()).toBe(3);
  });

  it("keeps a navigation inside the pane's own screen in the pane", async () => {
    const { history, stack, open, historyIndex } = createTestStack("/", 2);
    const list = await open("/list/1");
    const item = await open("/list/1/item/1");

    void list.router.navigate({ to: "/list/$listId", params: { listId: "1" }, search: { tab: 2 } });
    await settle();

    expect(list.location.href).toBe("/list/1?tab=2");
    // The current screen and the browser URL are untouched.
    expect(stack.getSnapshot().top).toBe(item);
    expect(history.location.pathname).toBe("/list/1/item/1");
    expect(historyIndex()).toBe(2);
  });

  it("goes back from a pane to the screen it was opened from", async () => {
    const { stack, open, panePaths, historyIndex } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    await open("/list/1/item/1");

    list.router.history.back();
    await settle();
    stack.finishTransition();

    // Leaving the list leaves the item opened from it too.
    expect(stack.getSnapshot().top).toBe(home);
    expect(historyIndex()).toBe(0);
    expect(panePaths()).toEqual([]);
  });

  it("does nothing on back from the leftmost pane when nothing is behind it", async () => {
    const { stack, open, historyIndex } = createTestStack("/", 2);
    const home = stack.getSnapshot().top;
    const list = await open("/list/1");

    home.router.history.back();
    await settle();

    expect(stack.getSnapshot().top).toBe(list);
    expect(historyIndex()).toBe(1);
  });

  it("does not go back for a screen below that is not a pane", async () => {
    const { stack, open, historyIndex } = createTestStack("/", 3);
    const home = stack.getSnapshot().top;

    await open("/list/1");
    const settings = await open("/settings");

    home.router.history.back();
    stack.getSnapshot().below?.router.history.back();
    await settle();

    expect(stack.getSnapshot().top).toBe(settings);
    expect(historyIndex()).toBe(2);
  });
});

describe("panes with no history behind them", () => {
  it("opens from a mounted parent into the first history position", async () => {
    const { stack, panePaths, historyIndex, history } = createTestStack("/list/7/item/3", 3);
    const [, list] = stack.getSnapshot().panes;

    void list!.router.navigate({ to: "/list/7/item/4" });
    await settle();

    expect(history.location.pathname).toBe("/list/7/item/4");
    expect(historyIndex()).toBe(0);
    expect(panePaths()).toEqual(["/", "/list/7"]);
    expect(stack.getSnapshot().panes[1]).toBe(list);
  });

  it("opens from the leftmost mounted parent in place of both screens beside it", async () => {
    const { stack, panePaths, historyIndex, history } = createTestStack("/list/7/item/3", 3);
    const [home] = stack.getSnapshot().panes;

    void home!.router.navigate({ to: "/list/8" });
    await settle();

    // Still inside the app: the only history position became the other list.
    expect(history.location.pathname).toBe("/list/8");
    expect(historyIndex()).toBe(0);
    expect(panePaths()).toEqual(["/"]);
    expect(stack.canGoBack()).toBe(true);
  });

  it("goes back from a mounted parent onto its own parent", async () => {
    const { stack, panePaths, historyIndex, history } = createTestStack("/list/7/item/3", 3);
    const [, list] = stack.getSnapshot().panes;

    list!.router.history.back();
    await settle();
    stack.finishTransition();

    expect(history.location.pathname).toBe("/");
    expect(historyIndex()).toBe(0);
    expect(panePaths()).toEqual([]);
    expect(stack.getSnapshot().below).toBeUndefined();
    expect(stack.canGoBack()).toBe(false);
  });

  it("goes back from a pane at the first history position onto its parent", async () => {
    const { stack, open, panePaths, historyIndex, history } = createTestStack("/list/7", 3);
    const list = stack.getSnapshot().top;

    await open("/list/7/item/3");
    expect(panePaths()).toEqual(["/", "/list/7"]);

    list.router.history.back();
    await settle();
    stack.finishTransition();

    expect(history.location.pathname).toBe("/");
    expect(historyIndex()).toBe(0);
    expect(panePaths()).toEqual([]);
  });
});
