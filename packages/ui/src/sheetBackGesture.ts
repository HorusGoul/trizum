import { animate, type MotionValue } from "motion/react";
import { useRef, type RefObject } from "react";
import type { ModalSheetBackGesture } from "./modalSheetNavigation.js";

/** A sheet's own vertical position and height, as its library tracks them. */
export interface SheetPosition {
  y: MotionValue<number>;
  height: number;
}

/**
 * Lets a back gesture drag a sheet down. While the gesture runs the sheet
 * follows it 1:1; on cancel a spring seeded with the release velocity puts it
 * back, and a new gesture can catch it there mid-way.
 *
 * `give` is how much of the gesture the sheet follows: 1 for a sheet that can
 * be dismissed, a small fraction for a locked one that only resists.
 */
export function useSheetBackGesture(
  positionRef: RefObject<SheetPosition | null>,
  give: number,
): ModalSheetBackGesture {
  const motion = useRef<{ caughtAt: number; settle: { stop: () => void } | undefined }>({
    caughtAt: 0,
    settle: undefined,
  });

  return {
    begin: () => {
      const position = positionRef.current;

      motion.current.settle?.stop();
      motion.current.settle = undefined;
      // Continue from wherever the sheet is, as a fraction of its travel.
      motion.current.caughtAt = position
        ? position.y.get() / (position.height || window.innerHeight)
        : 0;
    },
    update: (progress) => {
      const position = positionRef.current;

      if (!position) return;

      const travel = position.height || window.innerHeight;
      position.y.set(Math.min(motion.current.caughtAt + progress * give, 1) * travel);
    },
    cancel: (velocity = 0) => {
      const position = positionRef.current;

      if (!position) return;

      // No bounce: nothing was thrown, the sheet is being put back.
      motion.current.settle = animate(position.y, 0, {
        type: "spring",
        bounce: 0,
        duration: 0.3,
        velocity: velocity * give * (position.height || window.innerHeight),
      });
    },
  };
}
