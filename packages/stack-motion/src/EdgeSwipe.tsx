import { useRef } from "react";
import type { BackGesture } from "./backGesture.js";

const EDGE_WIDTH = 14;
const DRAG_SLOP = 8;

/**
 * How the screen takes up the finger's motion. Showing the screen below costs a few frames
 * when a gesture starts, and a finger covers real distance in that time: following it exactly
 * from the first frame makes the screen leap to it. So the screen starts out trailing the
 * finger by `SOFT_START_LAG_MS` and closes that gap over `SOFT_START_MS`. After that it is
 * the finger.
 */
const SOFT_START_MS = 160;
const SOFT_START_LAG_MS = 55;

/** A frame longer than this is a stall. It counts as this much, so the gap it left is still eased. */
const LONGEST_FRAME_MS = 24;

/** Stand-in for an iOS edge pan: drag from the left edge to peek the screen below. */
export function EdgeSwipe({ backGesture }: { backGesture: BackGesture }) {
  const drag = useRef<{
    /** The pointer that started the drag. Another finger on the strip is not part of it. */
    pointerId: number;
    startX: number;
    samples: { x: number; at: number }[];
    /** Where the finger is, as progress. */
    finger: number;
    /** Where the screen is. It trails the finger during the soft start. */
    shown: number;
    /** How much of the soft start has played, in ms. */
    softFor: number;
    lastFrameAt: number | undefined;
    frame: number;
  }>(null);

  function follow(now: number) {
    const current = drag.current;

    if (!current) return;

    current.frame = 0;

    const elapsed = Math.min(now - (current.lastFrameAt ?? now), LONGEST_FRAME_MS);
    current.lastFrameAt = now;
    current.softFor += elapsed;

    const lag = SOFT_START_LAG_MS * Math.max(0, 1 - current.softFor / SOFT_START_MS);

    current.shown =
      lag === 0
        ? current.finger
        : current.shown + (current.finger - current.shown) * (1 - Math.exp(-elapsed / lag));

    backGesture.update(current.shown);

    // Keeps closing the gap while the finger rests; once closed, the next move restarts it.
    if (current.shown !== current.finger) current.frame = requestAnimationFrame(follow);
  }

  function finish(commit: boolean) {
    const current = drag.current;

    if (!current) return;

    cancelAnimationFrame(current.frame);
    drag.current = null;
    backGesture.end(commit);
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
        if (drag.current) return;

        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          samples: [],
          finger: 0,
          shown: 0,
          softFor: 0,
          lastFrameAt: undefined,
          frame: 0,
        };

        // On touch down, before the finger has moved: the screen below is shown while
        // nothing has to follow anything yet.
        backGesture.begin();
      }}
      onPointerMove={(event) => {
        const current = drag.current;

        if (current?.pointerId !== event.pointerId) return;

        const distance = event.clientX - current.startX - DRAG_SLOP;

        if (distance <= 0 && current.finger === 0) return;

        current.samples.push({ x: event.clientX, at: event.timeStamp });
        current.samples = current.samples.slice(-5);
        current.finger = Math.min(Math.max(distance / window.innerWidth, 0), 1);

        if (current.frame === 0) current.frame = requestAnimationFrame(follow);
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return;

        const samples = drag.current.samples;
        const first = samples[0];
        const last = samples.at(-1);

        const velocity =
          first && last && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;

        finish(velocity > 0.4 || (backGesture.getState().progress > 0.5 && velocity > -0.2));
      }}
      onPointerCancel={(event) => {
        if (drag.current?.pointerId === event.pointerId) finish(false);
      }}
      onLostPointerCapture={(event) => {
        // Already ended by a pointer up or cancel unless the capture was taken away.
        if (drag.current?.pointerId === event.pointerId) finish(false);
      }}
    />
  );
}
