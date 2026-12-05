import { describe, expect, test, vi } from "vitest";
import { createBrowserHistory } from "../src/browser";
import type { SubscriberArgs } from "../src/types";

function createBrowserHistoryHarness() {
  const location = {
    pathname: "/",
    search: "",
    hash: "",
  };

  const pushState = vi.fn<History["pushState"]>();
  const replaceState = vi.fn<History["replaceState"]>();
  const go = vi.fn<History["go"]>();
  const listeners: Record<string, (e?: any) => any> = {};

  const nativeHistory = {
    state: { __TSR_index: 0, __TSR_key: "0" },
    length: 1,
    pushState,
    replaceState,
    back: vi.fn<History["back"]>(),
    forward: vi.fn<History["forward"]>(),
    go,
  };

  const win = {
    location,
    history: nativeHistory,
    addEventListener: vi.fn<(event: string, handler: (e?: any) => any) => void>(
      (event, handler) => {
        listeners[event] = handler;
      },
    ),
    removeEventListener: vi.fn<(event: string, handler: (e?: any) => any) => void>(),
  };

  const history = createBrowserHistory({ window: win });

  return {
    history,
    nativeHistory,
    location,
    go,
    listeners,
  };
}

describe("blocked pop must not notify a successful navigation", () => {
  test("blocked popstate does not notify subscribers of BACK/FORWARD", async () => {
    const { history, nativeHistory, location, listeners } = createBrowserHistoryHarness();

    nativeHistory.state = { __TSR_index: 1, __TSR_key: "1" };
    location.pathname = "/step1";
    await listeners.popstate?.();

    history.block({ blockerFn: () => true });

    const subscriber = vi.fn<(opts: SubscriberArgs) => void>();
    history.subscribe(subscriber);

    nativeHistory.state = { __TSR_index: 2, __TSR_key: "2" };
    location.pathname = "/step2";
    await listeners.popstate?.();

    expect(subscriber).not.toHaveBeenCalled();
    history.destroy();
  });
});
