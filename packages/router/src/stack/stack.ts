// The stack of screens. Each entry gets its own router instance whose history is frozen at
// that entry's location, so a screen that is no longer on top keeps rendering against the
// state it had when it was left.
//
// One entry can span several browser history entries: opening an overlay that lives in the
// URL of the same screen (a calculator, a media gallery) adds a history entry but stays
// inside the entry, handled by its own router.

import { createHistory, type HistoryLocation, type RouterHistory } from "@trizum/router-history";
import type { AnyRouter, RoutePresentation } from "@trizum/router-core";

type ParsedHistoryState = HistoryLocation["state"];

export interface EntryPresentation {
  /** `screen` replaces what is under it; `modal` sits over it and leaves it visible. */
  presentation: RoutePresentation;
  /** What is mounted under the entry when no history is behind it, as on a deep link. */
  parent: string | undefined;
}

export interface StackEntry<Router extends AnyRouter = AnyRouter> extends EntryPresentation {
  id: number;
  /** First browser history position (`__TSR_index`) this entry covers. */
  index: number;
  /** The history position its location is at now; above `index` while an in-screen overlay is open. */
  currentIndex: number;
  location: HistoryLocation;
  history: RouterHistory;
  router: Router;
  /** Window scroll offset the screen had while it was on top. */
  scrollY: number;
  /** The entry navigated while it was not on top, so the browser URL for it is out of date. */
  retargeted: boolean;
  /** The parent mounted under an entry with no history behind it. It has no browser history entry yet. */
  synthetic: boolean;
  /** For a synthetic entry, the parent href it was mounted for. Its own location may move on. */
  mountedAs: string | undefined;
}

export interface StackSnapshot<Router extends AnyRouter = AnyRouter> {
  top: StackEntry<Router>;
  below: StackEntry<Router> | undefined;
  /** The entry that owns the document flow and the window scroll: the topmost screen. */
  base: StackEntry<Router>;
  /**
   * The screen under `base` while a modal is on top. It is not part of any
   * transition, but it must stay mounted: it is what a back gesture peeks once
   * the modal is closed.
   */
  kept: StackEntry<Router> | undefined;
  /**
   * The screens shown beside `base`, leftmost first, when the stack has more than one column.
   * Each is the screen the next one was opened from, and stays usable: a link in one opens
   * its target in place of whatever is to its right.
   */
  panes: StackEntry<Router>[];
  /**
   * The panes the screen below had before a screen that takes the whole window opened over
   * them. They stay mounted, hidden, so Back finds every screen as it was left.
   */
  keptPanes: StackEntry<Router>[];
  /** The entry that was on top before a pop, kept until its exit finishes. */
  leaving: StackEntry<Router> | undefined;
  transition: "push" | "pop" | undefined;
  /** Bumped when a screen below finished loading, so its hidden tree renders the result. */
  warmed: number;
  /** How many history events the stack has answered. A driver waiting for one compares it. */
  moves: number;
  log: string[];
}

const knownLocationsKey = "__trizum_router_stack_locations";

/** A browser history position: where it points and which entry (by first index) covers it. */
type KnownLocation = {
  href: string;
  state: ParsedHistoryState;
  base: number;
  /** The window scroll offset the screen had when it was last left. */
  scrollY?: number;
  /** The screen navigated while hidden: the browser still holds its old URL for this position. */
  retargeted?: boolean;
};

function readKnownLocations(): KnownLocation[] {
  try {
    // SAFETY: only this module writes the key, always as a KnownLocation array; a stale or
    // foreign value is discarded below when its history key does not match the current entry.
    return JSON.parse(sessionStorage.getItem(knownLocationsKey) ?? "[]") as KnownLocation[];
  } catch {
    return [];
  }
}

function toLocation({ href, state }: Omit<KnownLocation, "base">): HistoryLocation {
  const url = new URL(href, window.location.origin);

  return { href, pathname: url.pathname, search: url.search, hash: url.hash, state };
}

export interface StackOptions<Router extends AnyRouter> {
  /** The history the user navigates: the browser's, or a memory history in tests. */
  history: RouterHistory;
  /**
   * Creates the router of one entry. It must use the history it is given, which stays at
   * that entry's location, and every call must use the same route tree.
   */
  createRouter: (history: RouterHistory) => Router;
  /**
   * Whether a push stays inside the current screen, as an overlay kept in its URL does.
   * Defaults to comparing pathnames.
   */
  isSameScreen?: (from: HistoryLocation, to: HistoryLocation) => boolean;
}

export function createStack<Router extends AnyRouter>({
  history: realHistory,
  createRouter: createEntryRouter,
  isSameScreen = (from, to) => from.pathname === to.pathname,
}: StackOptions<Router>) {
  const describe = (router: Router, location: HistoryLocation): EntryPresentation => ({
    presentation: router.getPresentation(location.pathname),
    parent: router.getParent(location),
  });

  // Persisted so a reload can still peek the entry below.
  const known = readKnownLocations();
  const entries = new Set<StackEntry<Router>>();
  // Every entry whose router is still held, including one that is animating out.
  const undisposed = new Set<StackEntry<Router>>();
  const listeners = new Set<() => void>();
  const log: string[] = [];
  let nextId = 0;
  let skipNextPopTransition = false;
  let warmed = 0;
  let moves = 0;
  let syncingRetargetedUrl = false;
  /** The location wanted of the screen below while a replace by it is turned into a pop. */
  let returningToBelow: string | undefined;
  /** How many screens the host can show side by side. */
  let columns = 1;

  /** What a pane asked a history position to become, once the screens above it have been popped. */
  let pendingReplace:
    | { index: number; path: string; state: ParsedHistoryState | undefined }
    | undefined;

  /** The next replace is a pane putting another screen in a position, not the screen there moving on. */
  let replacesScreen = false;
  let snapshot: StackSnapshot<Router>;

  function note(message: string) {
    log.unshift(`${new Date().toISOString().slice(14, 23)} ${message}`);
    log.length = Math.min(log.length, 12);
  }

  function persist() {
    try {
      sessionStorage.setItem(knownLocationsKey, JSON.stringify(known));
    } catch {
      // Storage is full or unavailable. The stack works without it; only a reload loses
      // what was under the current screen.
    }
  }

  /** Recreates the entry of a history position the stack has seen before. */
  function restoreEntry(location: KnownLocation) {
    const entry = makeEntry(toLocation(location), location.base);

    entry.scrollY = location.scrollY ?? 0;
    entry.retargeted = location.retargeted === true;

    return entry;
  }

  function makeEntry(location: HistoryLocation, base = location.state.__TSR_index) {
    // SAFETY: `history`, `router` and the presentation fields are assigned below, before the
    // entry leaves this function; the history closes over the entry, so it has to exist first.
    const entry = {
      id: nextId++,
      index: base,
      currentIndex: location.state.__TSR_index,
      location,
      scrollY: 0,
      retargeted: false,
      synthetic: false,
      mountedAs: undefined,
    } as StackEntry<Router>;

    // A screen that is not on top must not open something over the screen the
    // user is looking at, nor rewrite the URL of a different entry. Its
    // navigation retargets the entry itself; the browser URL catches up when
    // the entry becomes the top one again.
    const retarget = (kind: string, path: string, state: ParsedHistoryState) => {
      // A parent that redirects to the screen it is mounted under, as a guard sending the
      // user back to where they are, is no place to go back to.
      if (
        entry.synthetic &&
        isSameScreen(toLocation({ href: path, state }), snapshot.top.location)
      ) {
        note(`parent #${entry.id} leads back to #${snapshot.top.id}, dropped`);
        snapshot.top.parent = undefined;
        entries.delete(entry);
        publish(snapshot.top, snapshot.leaving, snapshot.transition);

        return;
      }

      entry.location = toLocation({
        href: path,
        state: {
          ...state,
          __TSR_index: entry.currentIndex,
          __TSR_key: entry.location.state.__TSR_key,
          key: entry.location.state.key,
        },
      });
      Object.assign(entry, describe(entry.router, entry.location));
      entry.retargeted = true;
      // The saved offset belonged to the screen this entry no longer shows.
      entry.scrollY = 0;

      if (!entry.synthetic) {
        known[entry.currentIndex] = {
          href: entry.location.href,
          state: entry.location.state,
          base: entry.index,
          retargeted: true,
        };
        persist();
      }

      note(`hidden ${kind} retargets entry #${entry.id} -> ${path}`);
      publish(snapshot.top, snapshot.leaving, snapshot.transition);
    };

    const isPane = () => snapshot.panes.includes(entry);

    // A pane is on screen and usable. The detail it opens takes the place of everything to its
    // right: tapping another expense in the list swaps the open expense, it does not stack.
    const openFromPane = (path: string, state: ParsedHistoryState) => {
      // A parent mounted as a pane has no history position: what it opens takes the first one.
      const index = Math.max(entry.currentIndex + 1, 0);
      const beside = entryCovering(index, entry);

      // What it asks for is already open beside it: only what was opened from that goes.
      if (beside?.location.href === path) {
        const { top } = snapshot;

        if (beside !== top) realHistory.go(beside.currentIndex - top.currentIndex);

        return;
      }

      note(`pane #${entry.id} opens ${path} in place of what is beside it`);
      putAt(index, path, state);
    };

    /** Back on a pane leaves that pane's screen, and with it everything opened from it. */
    const leavePane = () => {
      if (!isPane()) return;

      note(`back on pane #${entry.id} leaves it and what is beside it`);

      if (entry.index > 0) {
        realHistory.go(entry.index - 1 - snapshot.top.currentIndex);
      } else if (entry.parent !== undefined) {
        // No history is behind the pane, so its parent takes the first position.
        putAt(0, entry.parent, undefined);
      }
    };

    entry.history = createHistory({
      getLocation: () => entry.location,
      getLength: () => realHistory.length,
      pushState: (path, state: ParsedHistoryState) => {
        if (snapshot.top !== entry) {
          const target = toLocation({ href: path, state });

          if (!isPane() || isSameScreen(entry.location, target)) retarget("push", path, state);
          // A detail belongs beside the pane, in place of what is there.
          else if (entry.router.getPresentation(target.pathname) === "detail") {
            openFromPane(path, state);
          }
          // Any other screen goes over every screen shown, and Back returns to them as they were.
          else realHistory.push(path, state);

          return;
        }

        realHistory.push(path, state);
      },
      replaceState: (path, state: ParsedHistoryState) => {
        if (snapshot.top !== entry) {
          retarget("replace", path, state);

          return;
        }

        realHistory.replace(path, state);
      },
      // Only the screen on top moves through history. One that was left, or is already gone,
      // may still finish something and ask to go back: that must not pop the screen the user
      // is looking at now.
      go: (delta) => {
        if (snapshot.top !== entry) {
          if (delta === -1) leavePane();

          return;
        }

        // One step back is the stack's to take: it may lead onto a parent with no history entry.
        if (delta === -1) back();
        else realHistory.go(delta);
      },
      back: () => {
        if (snapshot.top === entry) back();
        else leavePane();
      },
      forward: () => {
        if (snapshot.top === entry) realHistory.forward();
      },
      createHref: (path) => realHistory.createHref(path),
      notifyOnIndexChange: false,
    });
    entry.router = createEntryRouter(entry.history);
    ownWindowScroll(entry);
    Object.assign(entry, describe(entry.router, location));
    entries.add(entry);
    undisposed.add(entry);

    return entry;
  }

  /**
   * A router scrolls the window to the top after every navigation it renders. In a stack only
   * the screen that owns the window may do that: a screen below it, or a modal over it, must not.
   *
   * A router also re-renders its unchanged location after it pushes: the push opened a new
   * entry, so its own location never moved. That is not a navigation of this screen either.
   */
  function ownWindowScroll(entry: StackEntry<Router>) {
    const allowedByApp = entry.router.options.resetWindowScroll;
    let lastScrolledKey: string | undefined;

    entry.router.options.resetWindowScroll = (event) => {
      const key = event.toLocation.state.__TSR_key;
      const moved = key !== lastScrolledKey;
      lastScrolledKey = key;

      return moved && snapshot.base === entry && (allowedByApp?.(event) ?? true);
    };
  }

  /** Moves an entry to another history position it covers, handled by its own router. */
  function moveWithin(entry: StackEntry<Router>, location: HistoryLocation) {
    entry.currentIndex = location.state.__TSR_index;
    entry.location = location;
    Object.assign(entry, describe(entry.router, location));
    entry.history.notify({ type: "REPLACE" });
  }

  function warmUp(entry: StackEntry<Router>) {
    // Loaded before it is rendered, so the screen is ready by the time it is peeked.
    void entry.router.load().then(() => {
      if (!entries.has(entry)) return;

      warmed++;
      snapshot = { ...snapshot, warmed };
      listeners.forEach((listener) => listener());
    });
  }

  function entryCovering(index: number, except: StackEntry<Router>) {
    for (const entry of entries) {
      if (entry !== except && entry.index <= index && index <= entry.currentIndex) return entry;
    }

    return undefined;
  }

  function entryBelow(top: StackEntry<Router>) {
    const target = top.index - 1;
    const existing = entryCovering(target, top);

    // A parent mounted for the screen that was here before is not this screen's parent.
    if (existing?.synthetic && existing.mountedAs !== top.parent) entries.delete(existing);
    else if (existing) return existing;

    const location = target >= 0 ? known[target] : undefined;

    if (location) {
      const entry = restoreEntry(location);
      warmUp(entry);

      return entry;
    }

    // History the stack knows nothing about is still history: Back goes there, not to a parent.
    if (target >= 0 || top.parent === undefined) return undefined;

    const parent = toLocation({
      href: top.parent,
      state: { __TSR_index: target, __TSR_key: "parent", key: "parent" },
    });

    // A parent that is the same screen would put the screen under itself.
    if (isSameScreen(top.location, parent)) return undefined;

    // Nothing in history is behind this screen, so its logical parent is mounted there.
    const backdrop = makeEntry(parent);

    backdrop.synthetic = true;
    backdrop.mountedAs = top.parent;
    note(`parent #${backdrop.id} under #${top.id} -> ${top.parent}`);
    warmUp(backdrop);

    return backdrop;
  }

  /**
   * A `detail` screen is shown beside the screen it was opened from, as far as there are
   * columns for it: an expense beside its party, and that party beside the party list.
   *
   * Only beside its parent, though. A party reached from another party, as after moving a
   * debt to it, has nothing to do with the screen under it and takes the whole window.
   */
  function panesOf(base: StackEntry<Router>) {
    const panes: StackEntry<Router>[] = [];

    for (let shown = base; panes.length < columns - 1 && shown.presentation === "detail";) {
      const beside = entryBelow(shown);

      if (!beside || shown.parent === undefined) break;

      const parent = toLocation({ href: shown.parent, state: beside.location.state });

      if (!isSameScreen(beside.location, parent)) break;

      panes.unshift(beside);
      shown = beside;
    }

    return panes;
  }

  function publish(
    top: StackEntry<Router>,
    leaving: StackEntry<Router> | undefined,
    transition: StackSnapshot<Router>["transition"],
  ) {
    const below = entryBelow(top);
    const base = top.presentation === "modal" && below ? below : top;
    const kept = base === top ? undefined : entryBelow(base);

    const panes = panesOf(base);

    const keptPanes =
      base === top && below ? panesOf(below).filter((pane) => !panes.includes(pane)) : [];

    const alive = new Set([top, below, kept, ...panes, ...keptPanes]);

    // Only the top entry, the one below, the screen under a modal's base and the panes stay alive.
    for (const entry of entries) {
      if (!alive.has(entry)) entries.delete(entry);
    }

    known[top.currentIndex] = {
      href: top.location.href,
      state: top.location.state,
      base: top.index,
      scrollY: top.scrollY,
    };
    persist();

    snapshot = {
      top,
      below,
      base,
      kept,
      panes,
      keptPanes,
      leaving,
      transition,
      warmed,
      moves,
      log: [...log],
    };
    listeners.forEach((listener) => listener());

    for (const entry of undisposed) {
      if (alive.has(entry) || entry === leaving) continue;

      undisposed.delete(entry);
      // After React has unmounted the screen, which the listeners above only scheduled.
      setTimeout(() => entry.router.dispose());
    }
  }

  /**
   * A screen replaced by the screen under it is a way of going back to it: leaving a
   * party replaces the party with the home screen it was opened from. Kept as two history
   * entries, Back from that home screen would reveal the same home screen again.
   *
   * The replaced screen is left as it is, not moved to the new location: it is on its way
   * out, and rendering the screen below a second time in its place would only flash.
   */
  function returnToScreenBelow(top: StackEntry<Router>, location: HistoryLocation) {
    const below = snapshot.below;
    const alreadyReturning = returningToBelow !== undefined;

    if (!below || below.synthetic || !isSameScreen(below.location, location)) return false;

    // The positions left ahead cannot be removed, so they now belong to the screen below:
    // going forward to one stays inside it.
    known[top.currentIndex] = { href: location.href, state: location.state, base: below.index };

    for (let index = top.index; index < top.currentIndex; index++) {
      const covered = known[index];

      if (covered) covered.base = below.index;
    }

    persist();

    // The screen below may be asked for at another location of its own, such as another tab.
    returningToBelow = location.href;

    // A second replace before the pop lands must not go back twice.
    if (alreadyReturning) return true;

    note(`#${top.id} was replaced by the screen below it, back to #${below.id}`);
    skipNextPopTransition = true;
    realHistory.go(below.currentIndex - top.currentIndex);

    return true;
  }

  const start = realHistory.location;
  const startIndex = start.state.__TSR_index;

  // Forget persisted locations that belong to a different session history.
  if (known[startIndex]?.state.__TSR_key !== start.state.__TSR_key) known.length = 0;

  publish(makeEntry(start, known[startIndex]?.base), undefined, undefined);

  /**
   * Makes a history position below the top one show another screen: the screens above it
   * are popped first, then it is replaced.
   */
  function putAt(index: number, path: string, state: ParsedHistoryState | undefined) {
    const { top } = snapshot;

    if (top.currentIndex <= index) {
      replacesScreen = true;
      realHistory.replace(path, state);

      return;
    }

    pendingReplace = { index, path, state };
    skipNextPopTransition = true;
    realHistory.go(index - top.currentIndex);
  }

  const unsubscribe = realHistory.subscribe((event) => {
    const replace = pendingReplace;

    pendingReplace = undefined;
    answer(event);

    // The screens above the position are gone; now it becomes what was asked for.
    if (replace && event.location.state.__TSR_index === replace.index) {
      replacesScreen = true;
      realHistory.replace(replace.path, replace.state);
    }
  });

  function answer({ location, action }: Parameters<Parameters<RouterHistory["subscribe"]>[0]>[0]) {
    const previousTop = snapshot.top;
    const index = location.state.__TSR_index;
    const current = previousTop.currentIndex;

    // A gesture that already animated the exit skips the transition of the pop it asked
    // for. An event that turns out not to be that pop uses the request up all the same.
    const skipPopTransition = skipNextPopTransition;
    skipNextPopTransition = false;
    const opensScreen = replacesScreen && action.type === "REPLACE";
    replacesScreen = false;
    moves++;

    if (!syncingRetargetedUrl) {
      const { base } = snapshot;
      const leftAt = known[base.currentIndex];

      base.scrollY = window.scrollY;

      if (leftAt && !base.synthetic) leftAt.scrollY = base.scrollY;
    }

    const returnedTo = index === current ? undefined : returningToBelow;

    if (index !== current) returningToBelow = undefined;

    if (index === current) {
      const backdrop = snapshot.below;

      // Going back with no history behind replaces the screen with its parent, which is
      // already mounted underneath: the parent takes over the history entry.
      if (backdrop?.synthetic && backdrop.location.pathname === location.pathname) {
        entries.delete(previousTop);
        backdrop.synthetic = false;
        backdrop.index = index;
        moveWithin(backdrop, location);
        note(`parent #${backdrop.id} takes over @${index} -> ${location.href}`);

        const animate = !skipPopTransition;
        publish(backdrop, animate ? previousTop : undefined, animate ? "pop" : undefined);

        return;
      }

      if (
        action.type === "REPLACE" &&
        !syncingRetargetedUrl &&
        returnToScreenBelow(previousTop, location)
      ) {
        return;
      }

      // Another party in place of the open one is another screen, even on the same route:
      // it starts from nothing, as if it had been pushed, and not in the state of the one it replaces.
      if (opensScreen && !isSameScreen(previousTop.location, location)) {
        const entry = makeEntry(location);

        entries.delete(previousTop);
        note(
          `REPLACE #${previousTop.id} with ${entry.presentation} #${entry.id} -> ${location.href}`,
        );
        publish(entry, undefined, undefined);

        return;
      }

      note(`${action.type} in place #${previousTop.id} -> ${location.href}`);
      moveWithin(previousTop, location);
      publish(previousTop, snapshot.leaving, snapshot.transition);

      return;
    }

    if (index > current) {
      if (action.type === "PUSH") known.length = index;

      const stays =
        action.type === "PUSH"
          ? isSameScreen(previousTop.location, location)
          : known[index]?.base === previousTop.index;

      if (stays) {
        note(`${action.type} inside #${previousTop.id} @${index} -> ${location.href}`);
        moveWithin(previousTop, location);
        publish(previousTop, snapshot.leaving, snapshot.transition);

        return;
      }

      const entry = makeEntry(
        location,
        action.type === "PUSH" ? index : (known[index]?.base ?? index),
      );

      // Going forward returns to a screen at the offset it was left at.
      if (action.type !== "PUSH") entry.scrollY = known[index]?.scrollY ?? 0;

      note(`${action.type} ${entry.presentation} #${entry.id} @${index} -> ${location.href}`);
      publish(entry, undefined, index === current + 1 ? "push" : undefined);

      return;
    }

    if (index >= previousTop.index) {
      // Back inside the same screen: its router closes the overlay.
      note(`${action.type} inside #${previousTop.id} @${index} -> ${location.href}`);
      moveWithin(previousTop, location);
      publish(previousTop, snapshot.leaving, snapshot.transition);

      return;
    }

    const keptAlive = entryCovering(index, previousTop);
    const seen = known[index];

    // A screen that navigated while hidden comes back where it navigated to, not at the
    // URL the browser still holds for it.
    const entry =
      keptAlive ?? (seen?.retargeted ? restoreEntry(seen) : makeEntry(location, seen?.base));

    if (!keptAlive && seen && !seen.retargeted) entry.scrollY = seen.scrollY ?? 0;

    if (keptAlive && keptAlive.location.state.__TSR_key !== location.state.__TSR_key) {
      moveWithin(keptAlive, location);
    }

    note(
      `${action.type} to ${keptAlive ? "kept-alive" : "cold"} entry #${entry.id} @${index} -> ${location.href}`,
    );

    const animate = !skipPopTransition && (keptAlive !== undefined || index === current - 1);
    publish(entry, animate ? previousTop : undefined, animate ? "pop" : undefined);

    if (returnedTo !== undefined && entry.location.href !== returnedTo) {
      realHistory.replace(returnedTo);

      return;
    }

    if (entry.retargeted) {
      entry.retargeted = false;
      note(`syncing browser URL for retargeted entry #${entry.id}`);
      syncingRetargetedUrl = true;
      realHistory.replace(entry.location.href, entry.location.state);
      syncingRetargetedUrl = false;
    }
  }

  function back() {
    const { top, below } = snapshot;

    if (top.currentIndex === top.index && below?.synthetic) {
      realHistory.replace(below.location.href);
    } else realHistory.go(-1);
  }

  return {
    history: realHistory,
    /** Resolves once the entry's screen has rendered its current location. */
    whenScreenReady: (entry: StackEntry<Router>) => {
      const { state } = entry.router;

      if (state.status === "idle" && state.resolvedLocation) return Promise.resolve();

      return new Promise<void>((resolve) => {
        const unsubscribe = entry.router.subscribe("onRendered", () => {
          unsubscribe();
          resolve();
        });
      });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    /** Whether Back has somewhere to go inside the app. */
    canGoBack: () => snapshot.top.currentIndex > 0 || snapshot.below !== undefined,
    /** Goes back: a history pop, or onto the parent mounted under a screen with no history. */
    back,
    /** The gesture already animated the exit, so the pop must not animate again. */
    popWithoutTransition: () => {
      skipNextPopTransition = true;
      back();
    },
    finishTransition: () => {
      if (!snapshot.transition && !snapshot.leaving) return;

      publish(snapshot.top, undefined, undefined);
    },
    /** Remembers how far a screen is scrolled: the one that owns the window, or a pane. */
    saveScroll: (scrollY: number, entry: StackEntry<Router> = snapshot.base) => {
      entry.scrollY = scrollY;
    },
    /** How many screens the host can show side by side. One is a plain stack. */
    setColumns: (next: number) => {
      if (next === columns) return;

      columns = next;
      publish(snapshot.top, snapshot.leaving, snapshot.transition);
    },
    destroy: unsubscribe,
  };
}

export type Stack<Router extends AnyRouter = AnyRouter> = ReturnType<typeof createStack<Router>>;
