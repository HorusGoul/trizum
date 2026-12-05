import { animate } from "motion/react";
import { useEffect, useRef, type RefObject } from "react";
import { useBackTarget } from "@trizum/router/stack";

/**
 * A full-screen overlay fades and shrinks with the gesture. `onCommit` is what a committed
 * gesture does: pass the overlay's own close action, which also works with no history behind.
 */
export function useFadeOutBackGesture(
  isOpen: boolean,
  overlayRef: RefObject<HTMLElement | null>,
  onCommit?: () => void,
) {
  const motion = useRef<{
    progress: number;
    caughtAt: number;
    settle: { stop: () => void } | undefined;
  }>({ progress: 0, caughtAt: 0, settle: undefined });

  function show(progress: number) {
    const element = overlayRef.current;

    motion.current.progress = progress;

    if (!element) return;

    // Back at rest the overlay owns its styles again.
    element.style.opacity = progress === 0 ? "" : String(1 - progress);
    element.style.transform = progress === 0 ? "" : `scale(${1 - progress * 0.06})`;
  }

  // Each opening starts at rest, whatever the gesture that closed the last one left behind.
  useEffect(() => {
    if (isOpen) return;

    motion.current.settle?.stop();
    motion.current = { progress: 0, caughtAt: 0, settle: undefined };
  }, [isOpen]);

  useBackTarget(isOpen, {
    commit: onCommit,
    begin: () => {
      // A new gesture catches the overlay wherever its settle had got to.
      motion.current.settle?.stop();
      motion.current.settle = undefined;
      motion.current.caughtAt = motion.current.progress;
    },
    update: (progress) => show(Math.min(motion.current.caughtAt + progress, 1)),
    cancel: (velocity = 0) => {
      motion.current.settle = animate(motion.current.progress, 0, {
        type: "spring",
        bounce: 0,
        duration: 0.3,
        velocity,
        onUpdate: show,
        onComplete: () => show(0),
      });
    },
  });
}
