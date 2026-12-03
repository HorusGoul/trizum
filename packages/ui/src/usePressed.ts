import { useState } from "react";

/**
 * Tracks whether a button is physically being pressed.
 *
 * React Aria's `isPressed` render prop is also true for as long as the menu,
 * popover, or dialog the button opens is showing, which would leave press
 * feedback stuck on. `onPressChange` only reports real presses.
 */
export function usePressed(onPressChange?: (isPressed: boolean) => void) {
  const [isPressed, setIsPressed] = useState(false);

  return [
    isPressed,
    (next: boolean) => {
      setIsPressed(next);
      onPressChange?.(next);
    },
  ] as const;
}
