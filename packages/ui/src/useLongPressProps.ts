import type { MouseEvent } from "react";
import { useEffect, useRef } from "react";
import { useLongPress } from "react-aria";

export interface LongPressProps {
  /** Runs when the hold reaches the threshold, while the pointer is still down. */
  onLongPress?: () => void;
  /**
   * Runs when the pointer is released after a hold. Use it for work the browser
   * only allows inside the release gesture, such as writing to the clipboard.
   */
  onLongPressRelease?: () => void;
  /** Tells assistive technology what holding does. Required for either callback. */
  longPressDescription?: string;
  /** Limit the hold to one kind of pointer. By default a mouse and touch can both hold. */
  longPressPointerType?: "mouse" | "touch";
}

// How long after the pointer lifts the browser may still send the click for that press.
const lateClickWindow = 300;

interface LongPressHandlers {
  longPressProps: ReturnType<typeof useLongPress>["longPressProps"];
  describedBy: string | undefined;
  captureProps: {
    onPointerDownCapture: () => void;
    onPointerUpCapture: () => void;
    onClickCapture: (event: MouseEvent) => void;
  };
}

/**
 * Long-press handling for an element that already handles press through
 * `useButton` or `useLink`. A hold never also triggers the element's own press
 * or navigation: the click the browser sends after the release is cancelled,
 * while keyboard and assistive-technology activation keep working.
 */
export function useLongPressProps({
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  isDisabled,
  cancelledClick,
}: LongPressProps & {
  isDisabled?: boolean;
  /**
   * `stop` keeps the cancelled click from reaching the element's own handlers.
   * `prevent` only cancels its default action, for links, so React Aria still
   * receives the click it is waiting for.
   */
  cancelledClick: "stop" | "prevent";
}): LongPressHandlers {
  const wasHeld = useRef(false);
  const shouldCancelClick = useRef(false);

  const release = useRef<{ listeners: AbortController; timer?: ReturnType<typeof setTimeout> }>(
    null,
  );

  const isMounted = useRef(false);
  const isEnabledNow = useRef(false);
  const isEnabled = !isDisabled && Boolean(onLongPress || onLongPressRelease);

  // Everything waiting on one hold's release goes together, so nothing left
  // over from an earlier hold can end the next one early.
  function forgetRelease() {
    release.current?.listeners.abort();
    clearTimeout(release.current?.timer);
    release.current = null;
  }

  useEffect(() => {
    isEnabledNow.current = isEnabled;
  });

  useEffect(() => {
    isMounted.current = true;

    return () => {
      isMounted.current = false;
      release.current?.listeners.abort();
      clearTimeout(release.current?.timer);
    };
  }, []);

  const { longPressProps } = useLongPress({
    isDisabled: !isEnabled,
    accessibilityDescription: longPressDescription,
    pointerType: longPressPointerType,
    onLongPressStart: () => {
      wasHeld.current = false;
    },
    onLongPress: (event) => {
      // React Aria's timer survives the element being removed or disabled mid-hold.
      if (!isMounted.current || !isEnabledNow.current) return;

      wasHeld.current = true;
      shouldCancelClick.current = true;
      forgetRelease();

      // Only the click that ends this hold is cancelled. Without this, a later
      // click that never starts with a pointer press, such as one from a screen
      // reader, would be swallowed too.
      const listeners = new AbortController();
      const pending: NonNullable<typeof release.current> = { listeners };
      release.current = pending;

      const stopCancelling = () => {
        listeners.abort();
        pending.timer = setTimeout(() => {
          shouldCancelClick.current = false;
        }, lateClickWindow);
      };

      const ownerWindow = event.target.ownerDocument.defaultView;
      ownerWindow?.addEventListener("pointerup", stopCancelling, { signal: listeners.signal });
      ownerWindow?.addEventListener("pointercancel", stopCancelling, { signal: listeners.signal });

      onLongPress?.();
    },
  });

  return {
    longPressProps,
    describedBy: longPressProps["aria-describedby"],
    captureProps: {
      onPointerDownCapture: () => {
        shouldCancelClick.current = false;
        forgetRelease();
      },
      onPointerUpCapture: () => {
        if (wasHeld.current) {
          wasHeld.current = false;

          if (isEnabledNow.current) onLongPressRelease?.();
        }
      },
      onClickCapture: (event: MouseEvent) => {
        // Detail 0 is a keyboard or assistive-technology click, which must still activate.
        if (shouldCancelClick.current && event.detail > 0) {
          event.preventDefault();

          if (cancelledClick === "stop") event.stopPropagation();
        }
      },
    },
  };
}

export function joinIds(...ids: (string | undefined)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}
