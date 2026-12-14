import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  LazyMotion,
  animate,
  domAnimation,
  spring,
  m as motion,
  useMotionValue,
  useTransform,
  useReducedMotion,
} from "motion/react";
import { animate as animateNative } from "motion/mini";
import { Icon } from "./Icon.js";
import { cn } from "./utils.js";

const refreshThreshold = 72;
const pullRatio = 0.55;
const refreshingIndicatorHeight = 64;
const initialIndicatorScale = 0.85;

const indicatorSpring = {
  type: "spring",
  stiffness: 420,
  damping: 36,
} as const;

export function PullToRefresh({
  children,
  refreshAction,
  scrollElementRef,
}: {
  children: ReactNode;
  refreshAction: () => Promise<void>;
  scrollElementRef: RefObject<HTMLDivElement | null>;
}) {
  const reducedMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const refreshActionRef = useRef(refreshAction);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const isRefreshingRef = useRef(false);
  const pullDistance = useMotionValue(0);
  // A fast reversal can drive the cancellation spring past the resting edge.
  const visibleDistance = useTransform(pullDistance, (value) => Math.max(0, value));

  const indicatorScale = useTransform(
    pullDistance,
    [0, refreshThreshold],
    [initialIndicatorScale, 1],
    {
      clamp: true,
    },
  );

  const indicatorOpacity = useTransform(pullDistance, [0, 1], [0, 1], {
    clamp: true,
  });

  const iconRotate = useTransform(pullDistance, [0, refreshThreshold], [0, 180], {
    clamp: true,
  });

  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    refreshActionRef.current = refreshAction;
  }, [refreshAction]);

  function cancelPull() {
    animate(pullDistance, 0, reducedMotion ? { duration: 0.1 } : indicatorSpring);
  }

  function isScrolledToTop() {
    return (scrollElementRef.current?.scrollTop ?? 0) <= 0;
  }

  async function refresh() {
    const track = trackRef.current;

    if (!track || isRefreshingRef.current) return;

    isRefreshingRef.current = true;
    setIsRefreshing(true);

    // Only a committed refresh locks out re-grabs. Hand its transform to the
    // browser so a busy main thread can't stall the release spring.
    const transition = reducedMotion ? { duration: 0.1 } : { ...indicatorSpring, type: spring };
    const position = `translateY(${refreshingIndicatorHeight}px)`;
    const distance = pullDistance.get();

    try {
      // Motion generates the easing for transform strings on a 0–100 scale.
      const velocity = (pullDistance.getVelocity() * 100) / (refreshingIndicatorHeight - distance);

      const settle = animateNative(
        track,
        { transform: [`translateY(${distance}px)`, position] },
        { ...transition, velocity },
      );

      pullDistance.jump(refreshingIndicatorHeight);
      await Promise.allSettled([
        settle.finished,
        Promise.resolve().then(() => refreshActionRef.current()),
      ]);

      if (trackRef.current === track && indicatorRef.current) {
        animateNative(
          indicatorRef.current,
          { transform: [`scale(${indicatorScale.get()})`, `scale(${initialIndicatorScale})`] },
          transition,
        );
        await animateNative(track, { transform: [position, "translateY(0px)"] }, transition)
          .finished;
      }
    } finally {
      pullDistance.jump(0);
      isRefreshingRef.current = false;
      setIsRefreshing(false);
    }
  }

  function onTouchStart(event: TouchEvent) {
    if (event.touches.length !== 1 || isRefreshingRef.current || !isScrolledToTop()) {
      return;
    }

    const touch = event.touches[0];

    if (!touch) {
      return;
    }

    const currentDistance = Math.max(0, pullDistance.get());

    const rawDistance =
      currentDistance <= refreshThreshold
        ? currentDistance
        : refreshThreshold * Math.exp((currentDistance - refreshThreshold) / refreshThreshold);

    pullDistance.stop();
    touchStartRef.current = { x: touch.clientX, y: touch.clientY - rawDistance / pullRatio };
  }

  function onTouchMove(event: TouchEvent) {
    if (event.touches.length !== 1) {
      if (touchStartRef.current && !isRefreshingRef.current) {
        touchStartRef.current = null;
        cancelPull();
      }

      return;
    }

    const start = touchStartRef.current;
    const touch = event.touches[0];

    if (!start || !touch) {
      return;
    }

    const xDistance = touch.clientX - start.x;
    const yDistance = touch.clientY - start.y;

    if (Math.abs(xDistance) > Math.abs(yDistance)) {
      touchStartRef.current = null;
      cancelPull();

      return;
    }

    if (yDistance <= 0) {
      pullDistance.set(0);

      return;
    }

    if (!isScrolledToTop()) {
      touchStartRef.current = null;
      pullDistance.set(0);

      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const distance = yDistance * pullRatio;
    pullDistance.set(
      distance <= refreshThreshold
        ? distance
        : refreshThreshold +
            refreshThreshold * Math.log1p((distance - refreshThreshold) / refreshThreshold),
    );
  }

  function onTouchEnd() {
    if (!touchStartRef.current || isRefreshingRef.current) return;

    const shouldRefresh = pullDistance.get() >= refreshThreshold;

    touchStartRef.current = null;

    if (shouldRefresh) {
      void refresh().catch(() => undefined);

      return;
    }

    cancelPull();
  }

  function onTouchCancel() {
    if (!touchStartRef.current || isRefreshingRef.current) return;
    touchStartRef.current = null;
    cancelPull();
  }

  useEffect(() => {
    const root = rootRef.current;

    if (!root) {
      return;
    }

    root.addEventListener("touchstart", onTouchStart, { passive: true });
    // eslint-disable-next-line react-doctor/client-passive-event-listeners -- Pull-to-refresh must cancel top-edge rubber-band overscroll after the vertical pull gesture is recognized.
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    root.addEventListener("touchcancel", onTouchCancel, { passive: true });

    return () => {
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchCancel);
    };
  });

  return (
    <LazyMotion features={domAnimation}>
      <div ref={rootRef} className="min-h-full">
        {/* Keep the touch target still. The scrollport reveals the indicator as the list moves. */}
        <motion.div
          ref={trackRef}
          className="relative flex flex-col"
          style={{ y: visibleDistance }}
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-full flex h-24 items-end justify-center overflow-hidden"
          >
            <motion.div
              ref={indicatorRef}
              className="surface-overlay shadow-raised mb-3 flex size-10 items-center justify-center rounded-full text-neutral-600 dark:text-neutral-300"
              style={{
                opacity: indicatorOpacity,
                scale: indicatorScale,
              }}
            >
              <motion.span className="flex" style={{ rotate: isRefreshing ? 0 : iconRotate }}>
                <Icon
                  icon={isRefreshing ? "lucide.loader-circle" : "lucide.refresh-cw"}
                  width={20}
                  height={20}
                  className={cn(isRefreshing && "animate-spin")}
                />
              </motion.span>
            </motion.div>
          </div>

          {children}
        </motion.div>
      </div>
    </LazyMotion>
  );
}
