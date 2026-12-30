import { useEffect, useRef } from "react";
import { animate, useMotionValue, useTransform } from "motion/react";
import { useMediaQuery } from "@trizum/ui/useMediaQuery";

// One button height of native scrolling takes the action into the bar.
const buttonTravel = 56;

export function useAddButtonMotion(isEmpty: boolean) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const distance = useMotionValue(0);
  const previousTop = useRef(0);
  const hidden = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scale = useTransform(distance, [0, buttonTravel], [1, 0.18]);
  const opacity = useTransform(distance, [0, 14, buttonTravel], [1, 1, 0]);
  const pointerEvents = useTransform(distance, (value) => (value > 14 ? "none" : "auto"));

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  useEffect(() => {
    // An empty screen has no list scroll events to reveal a hidden action.
    if (!isEmpty) return;
    clearTimeout(settleTimer.current);
    previousTop.current = 0;
    hidden.current = false;
    distance.jump(0);
  }, [distance, isEmpty]);

  function settle() {
    const current = distance.get();
    // Require a little more travel to hide than to bring the action back.
    hidden.current = hidden.current ? current > buttonTravel - 12 : current >= 18;
    const target = hidden.current ? buttonTravel : 0;

    if (current === target) return;

    if (reducedMotion) distance.jump(target);
    else animate(distance, target, { type: "spring", stiffness: 440, damping: 42 });
  }

  function onScrollEnd() {
    // A wheel or trackpad can send a separate scrollend for every delta.
    // Wait for a gap so a burst never fights the release spring.
    clearTimeout(settleTimer.current);
    const current = distance.get();

    if (current > 0 && current < buttonTravel) {
      settleTimer.current = setTimeout(settle, 80);
    }
  }

  function onListScroll(list: HTMLDivElement) {
    // Clamp both samples to the current bounds. Virtual row measurement can
    // shorten the list, which must not look like a reversal at the bottom.
    const end = Math.max(0, list.scrollHeight - list.clientHeight);
    const top = Math.max(0, Math.min(list.scrollTop, end));
    const previous = Math.min(previousTop.current, end);
    const delta = top - previous;
    previousTop.current = top;

    if (!delta && top) return;

    clearTimeout(settleTimer.current);
    distance.stop();
    // A short scroll can settle fully hidden near the top. Spread the reveal
    // over the remaining scroll distance so the last pixel never causes a jump.
    const current = distance.get();
    const travel = delta < 0 && current > previous ? current * (top / previous) : current + delta;
    const next = top === 0 ? 0 : Math.max(0, Math.min(buttonTravel, travel));
    distance.set(next);

    if (next === 0 || next === buttonTravel) hidden.current = next === buttonTravel;

    // Older WebViews don't dispatch scrollend.
    if (!("onscrollend" in list)) onScrollEnd();
  }

  return {
    style: { scale: reducedMotion ? 1 : scale, opacity, pointerEvents },
    onListScroll,
    onScrollEnd,
  };
}
