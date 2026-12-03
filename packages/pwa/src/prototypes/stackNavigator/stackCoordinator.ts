// PROTOTYPE — throwaway. See ./README.md.
//
// Owns the stack of entries. Each entry gets its own router instance whose
// history is frozen at that entry's location, so a screen that is no longer on
// top keeps rendering against the state it had when it was left.
//
// One entry can span several browser history entries: opening an overlay that
// lives in the URL of the same screen (the calculator, the media gallery) adds
// a history entry but stays inside the entry, handled by its own router.

import { createHistory, type HistoryLocation, type RouterHistory } from "@tanstack/react-router";

type ParsedHistoryState = HistoryLocation["state"];

export interface EntryPresentation {
  /** `screen` replaces what is under it; `modal` sits over it and leaves it visible. */
  presentation: "screen" | "modal";
  /** What a modal shows underneath when nothing is under it, as on a deep link. */
  background: string | undefined;
}

export interface StackEntry<Router> extends EntryPresentation {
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
  /** A backdrop mounted under a deep-linked modal. It has no browser history entry yet. */
  synthetic: boolean;
}

export interface StackSnapshot<Router> {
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
  /** The entry that was on top before a pop, kept until its exit finishes. */
  leaving: StackEntry<Router> | undefined;
  transition: "push" | "pop" | undefined;
  /** Bumped when a screen below finished loading, so its hidden tree renders the result. */
  warmed: number;
  log: string[];
}

const knownLocationsKey = "__PROTOTYPE_stackNavigator_locations";

/** A browser history position: where it points and which entry (by first index) covers it. */
type KnownLocation = { href: string; state: ParsedHistoryState; base: number };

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

export function createStackCoordinator<Router>({
  realHistory,
  createEntryRouter,
  prewarm,
  describe,
  isSameScreen,
  disposeEntryRouter,
}: {
  /** Releases the router of an entry that left the stack and is no longer rendered. */
  disposeEntryRouter: (router: Router) => void;
  realHistory: RouterHistory;
  createEntryRouter: (history: RouterHistory) => Router;
  /** Loads a router that is not rendered yet, so its screen is ready before it is peeked. */
  prewarm: (router: Router) => Promise<void>;
  /** How the route at this path wants to be presented. */
  describe: (router: Router, pathname: string) => EntryPresentation;
  /** Whether a push stays inside the current screen, as an overlay in its URL does. */
  isSameScreen: (from: HistoryLocation, to: HistoryLocation) => boolean;
}) {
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
  let syncingRetargetedUrl = false;
  let snapshot: StackSnapshot<Router>;

  function note(message: string) {
    log.unshift(`${new Date().toISOString().slice(14, 23)} ${message}`);
    log.length = Math.min(log.length, 12);
  }

  function persist() {
    sessionStorage.setItem(knownLocationsKey, JSON.stringify(known));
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
    } as StackEntry<Router>;

    // A screen that is not on top must not open something over the screen the
    // user is looking at, nor rewrite the URL of a different entry. Its
    // navigation retargets the entry itself; the browser URL catches up when
    // the entry becomes the top one again.
    const retarget = (kind: string, path: string, state: ParsedHistoryState) => {
      entry.location = toLocation({
        href: path,
        state: {
          ...state,
          __TSR_index: entry.currentIndex,
          __TSR_key: entry.location.state.__TSR_key,
          key: entry.location.state.key,
        },
      });
      Object.assign(entry, describe(entry.router, entry.location.pathname));
      entry.retargeted = true;
      // The saved offset belonged to the screen this entry no longer shows.
      entry.scrollY = 0;

      if (!entry.synthetic) {
        known[entry.currentIndex] = {
          href: entry.location.href,
          state: entry.location.state,
          base: entry.index,
        };
        persist();
      }

      note(`background ${kind} retargets entry #${entry.id} -> ${path}`);
      publish(snapshot.top, snapshot.leaving, snapshot.transition);
    };

    entry.history = createHistory({
      getLocation: () => entry.location,
      getLength: () => realHistory.length,
      pushState: (path, state: ParsedHistoryState) => {
        if (snapshot.top !== entry) {
          retarget("push", path, state);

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
      go: (delta) => realHistory.go(delta),
      back: () => realHistory.back(),
      forward: () => realHistory.forward(),
      createHref: (path) => realHistory.createHref(path),
      notifyOnIndexChange: false,
    });
    entry.router = createEntryRouter(entry.history);
    Object.assign(entry, describe(entry.router, location.pathname));
    entries.add(entry);
    undisposed.add(entry);

    return entry;
  }

  /** Moves an entry to another history position it covers, handled by its own router. */
  function moveWithin(entry: StackEntry<Router>, location: HistoryLocation) {
    entry.currentIndex = location.state.__TSR_index;
    entry.location = location;
    Object.assign(entry, describe(entry.router, location.pathname));
    entry.history.notify({ type: "REPLACE" });
  }

  function warmUp(entry: StackEntry<Router>) {
    void prewarm(entry.router).then(() => {
      if (snapshot.below !== entry && snapshot.kept !== entry) return;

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

    if (existing) return existing;

    const location = target >= 0 ? known[target] : undefined;

    if (location) {
      const entry = makeEntry(toLocation(location), location.base);
      warmUp(entry);

      return entry;
    }

    if (top.presentation !== "modal" || top.background === undefined) return undefined;

    // A modal opened directly has nothing under it, so mount its declared background.
    const backdrop = makeEntry(
      toLocation({
        href: top.background,
        state: { __TSR_index: target, __TSR_key: "backdrop", key: "backdrop" },
      }),
    );

    backdrop.synthetic = true;
    note(`backdrop #${backdrop.id} for modal #${top.id} -> ${top.background}`);
    warmUp(backdrop);

    return backdrop;
  }

  function publish(
    top: StackEntry<Router>,
    leaving: StackEntry<Router> | undefined,
    transition: StackSnapshot<Router>["transition"],
  ) {
    const below = entryBelow(top);
    const base = top.presentation === "modal" && below ? below : top;
    const kept = base === top ? undefined : entryBelow(base);

    // Only the top entry, the one below, and the screen under a modal's base stay alive.
    for (const entry of entries) {
      if (entry !== top && entry !== below && entry !== kept) entries.delete(entry);
    }

    known[top.currentIndex] = {
      href: top.location.href,
      state: top.location.state,
      base: top.index,
    };
    persist();

    snapshot = { top, below, base, kept, leaving, transition, warmed, log: [...log] };
    listeners.forEach((listener) => listener());

    for (const entry of undisposed) {
      if (entry === top || entry === below || entry === kept || entry === leaving) continue;

      undisposed.delete(entry);
      // After React has unmounted the screen, which the listeners above only scheduled.
      setTimeout(() => disposeEntryRouter(entry.router));
    }
  }

  const start = realHistory.location;
  const startIndex = start.state.__TSR_index;

  // Forget persisted locations that belong to a different session history.
  if (known[startIndex]?.state.__TSR_key !== start.state.__TSR_key) known.length = 0;

  publish(makeEntry(start, known[startIndex]?.base), undefined, undefined);

  const unsubscribe = realHistory.subscribe(({ location, action }) => {
    const previousTop = snapshot.top;
    const index = location.state.__TSR_index;
    const current = previousTop.currentIndex;

    if (!syncingRetargetedUrl) snapshot.base.scrollY = window.scrollY;

    if (index === current) {
      const backdrop = snapshot.below;

      // Closing a deep-linked modal replaces it with the location its backdrop
      // already shows: the backdrop takes over the history entry, still mounted.
      if (backdrop?.synthetic && backdrop.location.pathname === location.pathname) {
        entries.delete(previousTop);
        backdrop.synthetic = false;
        backdrop.index = index;
        moveWithin(backdrop, location);
        note(`backdrop #${backdrop.id} takes over @${index} -> ${location.href}`);

        const animate = !skipNextPopTransition;
        skipNextPopTransition = false;
        publish(backdrop, animate ? previousTop : undefined, animate ? "pop" : undefined);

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
    const entry = keptAlive ?? makeEntry(location, known[index]?.base);

    if (keptAlive && keptAlive.location.state.__TSR_key !== location.state.__TSR_key) {
      moveWithin(keptAlive, location);
    }

    note(
      `${action.type} to ${keptAlive ? "kept-alive" : "cold"} entry #${entry.id} @${index} -> ${location.href}`,
    );

    const animate = !skipNextPopTransition && (keptAlive !== undefined || index === current - 1);
    skipNextPopTransition = false;
    publish(entry, animate ? previousTop : undefined, animate ? "pop" : undefined);

    if (entry.retargeted) {
      entry.retargeted = false;
      note(`syncing browser URL for retargeted entry #${entry.id}`);
      syncingRetargetedUrl = true;
      realHistory.replace(entry.location.href, entry.location.state);
      syncingRetargetedUrl = false;
    }
  });

  return {
    realHistory,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    /** The gesture already animated the exit, so the pop must not animate again. */
    popWithoutTransition: () => {
      skipNextPopTransition = true;

      if (snapshot.below?.synthetic) realHistory.replace(snapshot.below.location.href);
      else realHistory.go(-1);
    },
    finishTransition: () => {
      if (!snapshot.transition && !snapshot.leaving) return;

      publish(snapshot.top, undefined, undefined);
    },
    saveScroll: (scrollY: number) => {
      snapshot.base.scrollY = scrollY;
    },
    destroy: unsubscribe,
  };
}

export type StackCoordinator<Router> = ReturnType<typeof createStackCoordinator<Router>>;
