import { ButtonContext, useSlottedContext } from "react-aria-components";

/**
 * Whether a surrounding menu, popover, or dialog trigger reports this button as
 * pressed because what it opens is showing. React Aria does that for as long as
 * the overlay stays open, so press feedback has to ignore it or the button
 * looks stuck down.
 */
export function useIsHeldOpen(slot?: string | null) {
  return Boolean(useSlottedContext(ButtonContext, slot)?.isPressed);
}
