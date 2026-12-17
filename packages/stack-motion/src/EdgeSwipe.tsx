import { useRef, type PointerEvent } from "react";
import type { BackGesture } from "./backGesture.js";

const EDGE_WIDTH = 14;
const DRAG_SLOP = 8;

/** Stand-in for an iOS edge pan: drag from the left edge to peek the screen below. */
export function EdgeSwipe({ backGesture }: { backGesture: BackGesture }) {
  const drag = useRef<{
    pointerId: number;
    startX: number;
    width: number;
  }>(null);

  function track(event: PointerEvent) {
    const current = drag.current;

    if (current?.pointerId !== event.pointerId) return;

    const distance = event.clientX - current.startX - DRAG_SLOP;

    if (distance <= 0 && backGesture.getState().progress === 0) return;

    backGesture.update(distance / current.width, event.timeStamp);
  }

  function cancel(event: PointerEvent) {
    if (drag.current?.pointerId !== event.pointerId) return;

    drag.current = null;
    backGesture.end(false, 0);
  }

  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        bottom: 0,
        width: EDGE_WIDTH,
        zIndex: 2147483000,
        touchAction: "pan-y pinch-zoom",
      }}
      onPointerDown={(event) => {
        if (drag.current) return;

        // WebKit can start a native text drag on a repeated mouse swipe and swallow pointerup.
        if (event.pointerType === "mouse") event.preventDefault();

        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          width: window.innerWidth,
        };

        // Reveal the screen below before the first move.
        backGesture.begin("left", event.timeStamp);
      }}
      onPointerMove={track}
      onPointerUp={(event) => {
        const current = drag.current;

        if (current?.pointerId !== event.pointerId) return;

        track(event);
        drag.current = null;
        const velocity = backGesture.releaseVelocity(event.timeStamp);
        const speed = (velocity * current.width) / 1000;
        const commit = speed > 0.4 || (backGesture.getState().progress > 0.5 && speed > -0.2);

        backGesture.end(commit, velocity);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    />
  );
}
