import { useRef } from "react";
import type { BackGesture } from "./backGesture.js";

const EDGE_WIDTH = 14;
const DRAG_SLOP = 8;

/** Stand-in for an iOS edge pan: drag from the left edge to peek the screen below. */
export function EdgeSwipe({ backGesture }: { backGesture: BackGesture }) {
  const drag = useRef<{ startX: number; samples: { x: number; at: number }[]; active: boolean }>(
    null,
  );

  function finish(commit: boolean) {
    if (drag.current?.active) backGesture.end(commit);

    drag.current = null;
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
        touchAction: "none",
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, samples: [], active: false };
      }}
      onPointerMove={(event) => {
        const current = drag.current;

        if (!current) return;

        const distance = event.clientX - current.startX;

        if (!current.active) {
          if (distance < DRAG_SLOP) return;

          backGesture.begin();
          current.active = true;
        }

        current.samples.push({ x: event.clientX, at: event.timeStamp });
        current.samples = current.samples.slice(-5);
        backGesture.update((distance - DRAG_SLOP) / window.innerWidth);
      }}
      onPointerUp={() => {
        const samples = drag.current?.samples ?? [];
        const first = samples[0];
        const last = samples.at(-1);

        const velocity =
          first && last && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;

        finish(velocity > 0.4 || (backGesture.getState().progress > 0.5 && velocity > -0.2));
      }}
      onPointerCancel={() => finish(false)}
    />
  );
}
