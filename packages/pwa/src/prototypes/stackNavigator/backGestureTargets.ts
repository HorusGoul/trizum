// PROTOTYPE — throwaway. See ./README.md.
//
// Overlays that live in the URL of their screen (media gallery, QR scanner,
// calculator) register here while open, so a back gesture can move them before
// it commits. Committing is a plain history back: the route closes the overlay.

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
      update: (progress) => latest.current.update(progress),
      cancel: () => latest.current.cancel(),
    };

    targets.push(target);

    return () => {
      targets.splice(targets.indexOf(target), 1);
    };
  }, [isOpen]);
}

/** A full-screen overlay fades and shrinks with the gesture. */
export function useFadeOutBackGesture(isOpen: boolean, overlayRef: RefObject<HTMLElement | null>) {
  useBackGestureTarget(isOpen, {
    update: (progress) => {
      const element = overlayRef.current;

      if (!element) return;

      element.style.opacity = String(1 - progress);
      element.style.transform = `scale(${1 - progress * 0.06})`;
    },
    cancel: () => {
      const element = overlayRef.current;

      if (!element) return;

      const from = { opacity: element.style.opacity, transform: element.style.transform };
      element.style.opacity = "";
      element.style.transform = "";
      element.animate([from, { opacity: "1", transform: "scale(1)" }], {
        duration: 220,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
      });
    },
  });
}
