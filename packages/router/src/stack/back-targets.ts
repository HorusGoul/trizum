import { useEffect, useRef } from "react";

/**
 * Something open inside a screen that a back gesture moves before it commits: a gallery, a
 * scanner, a calculator kept in the screen's URL. Committing is a plain history back, which
 * closes it through its route, unless the target closes itself with `commit`.
 *
 * The stack keeps the registry. How a target looks while it moves is up to whoever registers it.
 */
export interface BackTarget {
  /** A gesture started. A target that is still settling should let itself be caught here. */
  begin?: () => void;
  /** The gesture moved; `progress` runs from 0 to 1. */
  update: (progress: number) => void;
  /** The gesture was released without committing: return to rest, starting at this velocity. */
  cancel: (velocity?: number) => void;
  /**
   * The gesture committed. Give it what the target's own close button does when that is
   * not always a history back: opened by a link, there is no entry to go back to.
   */
  commit?: () => void;
}

const targets: BackTarget[] = [];
const listeners = new Set<() => void>();

/** The target opened last, which is the one a back gesture moves first. */
export function topBackTarget() {
  return targets.at(-1);
}

export function onBackTargetsChange(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** Registers `target` for as long as `isOpen` is true. The latest `target` is always the one called. */
export function useBackTarget(isOpen: boolean, target: BackTarget) {
  const latest = useRef(target);

  useEffect(() => {
    latest.current = target;
  });

  useEffect(() => {
    if (!isOpen) return;

    const registered: BackTarget = {
      begin: () => latest.current.begin?.(),
      update: (progress) => latest.current.update(progress),
      cancel: (velocity) => latest.current.cancel(velocity),
      // Read when the gesture commits, so a target without one falls back to history.
      get commit() {
        return latest.current.commit;
      },
    };

    targets.push(registered);
    listeners.forEach((listener) => listener());

    return () => {
      targets.splice(targets.indexOf(registered), 1);
      listeners.forEach((listener) => listener());
    };
  }, [isOpen]);
}
