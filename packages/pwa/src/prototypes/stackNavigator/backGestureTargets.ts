// PROTOTYPE — throwaway. See ./README.md.
//
// Overlays that live in the URL of their screen (media gallery, QR scanner,
// calculator) register here while open, so a back gesture can move them before
// it commits. Committing is a plain history back: the route closes the overlay.

import { animate } from "motion/react";
import { useEffect, useRef, type RefObject } from "react";
import type { ModalSheetBackGesture } from "@trizum/ui/modalSheetNavigation";

const targets: ModalSheetBackGesture[] = [];

/** The most recently opened overlay that answers a back gesture. */
export function topBackGestureTarget() {
  return targets.at(-1);
}

export function useBackGestureTarget(isOpen: boolean, gesture: ModalSheetBackGesture) {
  const latest = useRef(gesture);

  useEffect(() => {
    latest.current = gesture;
  });

  useEffect(() => {
    if (!isOpen) return;

    const target: ModalSheetBackGesture = {
      begin: () => latest.current.begin?.(),
      update: (progress) => latest.current.update(progress),
      cancel: (velocity) => latest.current.cancel(velocity),
    };

    targets.push(target);

    return () => {
      targets.splice(targets.indexOf(target), 1);
    };
  }, [isOpen]);
}

/** A full-screen overlay fades and shrinks with the gesture. */
export function useFadeOutBackGesture(isOpen: boolean, overlayRef: RefObject<HTMLElement | null>) {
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

  useBackGestureTarget(isOpen, {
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
