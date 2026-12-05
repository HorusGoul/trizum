import type { ReactNode } from "react";
import type { AnyRouter } from "@trizum/router-core";
import type { StackSnapshot } from "./stack";

/**
 * Animates the stack. The stack decides what is on it and when that changes; a driver decides
 * how the change looks, and tells the stack when a transition has finished.
 *
 * `StackProvider` works without one: screens then swap at once.
 *
 * A driver is created for one stack and reaches it through its own reference, using
 * `getSnapshot`, `finishTransition`, `popWithoutTransition` and `whenScreenReady`.
 */
export interface StackDriver<Router extends AnyRouter = AnyRouter> {
  /** Called before paint after every change of the stack, once the screens are in the DOM. */
  sync: () => void;
  /**
   * Hands over the elements of an entry: its `screen`, and the `layer` its dialogs, menus and
   * popovers render into. `null` when the element is removed.
   */
  register: (entryId: number, part: "screen" | "layer", element: HTMLElement | null) => void;
  /** The screen below has been scrolled back to where it was left and can be shown. */
  markRevealed: () => void;
  subscribe: (listener: () => void) => () => void;
  /** A gesture or transition is in progress: screens are moving. */
  isMoving: () => boolean;
  /** The screen below must be visible now, as during a back gesture. */
  revealsBelow: () => boolean;
  /** Keep the screen below rendered while idle, trading memory for an instant first frame. */
  keepsBelowWarm: () => boolean;
  /** Elements the driver needs next to the screens, such as a dimming layer. */
  render?: (snapshot: StackSnapshot<Router>) => ReactNode;
}
