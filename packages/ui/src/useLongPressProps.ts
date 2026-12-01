import type { MouseEvent } from "react";
import { useRef } from "react";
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
  const isEnabled = !isDisabled && Boolean(onLongPress || onLongPressRelease);

  const { longPressProps } = useLongPress({
    isDisabled: !isEnabled,
    accessibilityDescription: longPressDescription,
    pointerType: longPressPointerType,
    onLongPressStart: () => {
      wasHeld.current = false;
    },
    onLongPress: (event) => {
      wasHeld.current = true;
      shouldCancelClick.current = true;

      // Only the click that ends this hold is cancelled. Without this, a later
      // click that never starts with a pointer press, such as one from a screen
      // reader, would be swallowed too.
      const stopCancelling = () => {
        setTimeout(() => {
          shouldCancelClick.current = false;
        }, lateClickWindow);
      };

      const ownerWindow = event.target.ownerDocument.defaultView;
      ownerWindow?.addEventListener("pointerup", stopCancelling, { once: true });
      ownerWindow?.addEventListener("pointercancel", stopCancelling, { once: true });

      onLongPress?.();
    },
  });

  return {
    longPressProps,
    describedBy: longPressProps["aria-describedby"],
    captureProps: {
      onPointerDownCapture: () => {
        shouldCancelClick.current = false;
      },
      onPointerUpCapture: () => {
        if (wasHeld.current) {
          wasHeld.current = false;
          onLongPressRelease?.();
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
