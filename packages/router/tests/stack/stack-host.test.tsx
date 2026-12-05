// What a host that mounts several routers at once (a stack of screens) needs from one router.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "../../src";

function createTestRouter(options?: {
  resetWindowScroll?: (event: { toLocation: { pathname: string } }) => boolean;
}) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });

  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <h1>Home</h1>,
  });

  const aboutRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/about",
    component: () => <h1>About</h1>,
  });

  const history = createMemoryHistory({ initialEntries: ["/"] });

  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, aboutRoute]),
    history,
    ...options,
  });

  return { history, router };
}

beforeEach(() => {
  vi.mocked(window.scrollTo).mockClear();
});

afterEach(() => {
  cleanup();
});

describe("resetWindowScroll", () => {
  it("resets the window scroll after a navigation by default", async () => {
    const { router } = createTestRouter();
    render(<RouterProvider router={router} />);
    await screen.findByText("Home");
    vi.mocked(window.scrollTo).mockClear();

    await act(() => router.navigate({ to: "/about" }));
    await screen.findByText("About");

    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0, left: 0 }));
  });

  it("leaves the window alone when the host says this router does not own it", async () => {
    const seen: Array<string> = [];

    const { router } = createTestRouter({
      resetWindowScroll: (event) => {
        seen.push(event.toLocation.pathname);

        return false;
      },
    });

    render(<RouterProvider router={router} />);
    await screen.findByText("Home");
    vi.mocked(window.scrollTo).mockClear();

    await act(() => router.navigate({ to: "/about" }));
    await screen.findByText("About");

    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(seen).toContain("/about");
  });

  it("is asked even when the navigation itself opted out of the reset", async () => {
    const resetWindowScroll = vi.fn<() => boolean>(() => true);
    const { router } = createTestRouter({ resetWindowScroll });
    render(<RouterProvider router={router} />);
    await screen.findByText("Home");
    resetWindowScroll.mockClear();
    vi.mocked(window.scrollTo).mockClear();

    await act(() => router.navigate({ to: "/about", resetScroll: false }));
    await screen.findByText("About");

    expect(resetWindowScroll).toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});

describe("dispose", () => {
  it("stops following its history and drops its listeners", async () => {
    const { history, router } = createTestRouter();
    const onResolved = vi.fn<() => void>();
    const view = render(<RouterProvider router={router} />);
    await screen.findByText("Home");
    router.subscribe("onResolved", onResolved);

    view.unmount();
    router.dispose();
    onResolved.mockClear();

    history.push("/about");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(router.state.location.pathname).toBe("/");
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("leaves another router on the same history working", async () => {
    const first = createTestRouter();
    const rootRoute = createRootRoute({ component: () => <Outlet /> });

    const aboutRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/about",
      component: () => <h1>Second about</h1>,
    });

    const second = createRouter({
      routeTree: rootRoute.addChildren([aboutRoute]),
      history: first.history,
    });

    const firstView = render(<RouterProvider router={first.router} />);
    await screen.findByText("Home");
    firstView.unmount();
    first.router.dispose();

    render(<RouterProvider router={second} />);
    await act(async () => {
      first.history.push("/about");
    });

    expect(await screen.findByText("Second about")).toBeDefined();
  });
});

describe("getPresentation and getParent", () => {
  function createPresentationRouter(isSignedOut: () => boolean) {
    const rootRoute = createRootRoute();
    const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/" });

    const accountRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/account",
      presentation: () => (isSignedOut() ? "modal" : "screen"),
      parent: "/",
    });

    const sheetRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/sheet",
      presentation: "modal",
    });

    const sheetStepRoute = createRoute({ getParentRoute: () => sheetRoute, path: "step" });

    return createRouter({
      routeTree: rootRoute.addChildren([
        homeRoute,
        accountRoute,
        sheetRoute.addChildren([sheetStepRoute]),
      ]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
  }

  it("defaults to a screen", () => {
    const router = createPresentationRouter(() => true);

    expect(router.getPresentation("/")).toBe("screen");
    expect(router.getParent({ pathname: "/" })).toBeUndefined();
  });

  it("asks a function each time", () => {
    let signedOut = true;
    const router = createPresentationRouter(() => signedOut);

    expect(router.getPresentation("/account")).toBe("modal");
    expect(router.getParent({ pathname: "/account" })).toBe("/");

    signedOut = false;

    expect(router.getPresentation("/account")).toBe("screen");
  });

  it("replaces a location with no history behind it by its parent on back", async () => {
    const history = createMemoryHistory({ initialEntries: ["/account"] });
    const rootRoute = createRootRoute();

    const router = createRouter({
      routeTree: rootRoute.addChildren([
        createRoute({ getParentRoute: () => rootRoute, path: "/" }),
        createRoute({ getParentRoute: () => rootRoute, path: "/account", parent: "/" }),
      ]),
      history,
    });

    router.back();

    expect(history.location.pathname).toBe("/");
    expect(history.location.state.__TSR_index).toBe(0);
  });

  it("lets a child route inherit the presentation of its parent", () => {
    const router = createPresentationRouter(() => true);

    expect(router.getPresentation("/sheet/step")).toBe("modal");
  });
});
