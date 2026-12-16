import { useEffect, useRef, useState } from "react";

// A tap is over before the press scale has visibly moved. Holding the pressed
// look this long lets the dip play before it springs back.
const minimumPressMs = 160;

/**
 * Tracks whether an element is physically being pressed, for the press scale.
 *
 * React Aria's `isPressed` render prop is also true for as long as the menu,
 * popover, or dialog a button opens is showing. That suits the pressed tint,
 * which marks the trigger as active, but the scale has to release with the
 * finger. `onPressChange` only reports real presses.
 */
export function usePressed(onPressChange?: (isPressed: boolean) => void) {
  const [isPressing, setIsPressing] = useState(false);
  const pressedAt = useRef(0);
  const release = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    return () => {
      clearTimeout(release.current);
      // A hidden Activity keeps state but cancels effects, including the pending release.
      setIsPressing(false);
    };
  }, []);

  function handlePressChange(next: boolean) {
    clearTimeout(release.current);

    if (next) {
      pressedAt.current = performance.now();
      setIsPressing(true);
    } else {
      const remaining = minimumPressMs - (performance.now() - pressedAt.current);

      if (remaining > 0) {
        release.current = setTimeout(() => setIsPressing(false), remaining);
      } else {
        setIsPressing(false);
      }
    }

    onPressChange?.(next);
  }

  return [isPressing, handlePressChange] as const;
}
