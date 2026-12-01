import { useRef } from "react";
import { mergeProps, useButton, useFocusRing, useHover, useLink } from "react-aria";
import { composeRenderProps, type ButtonProps, type LinkProps } from "react-aria-components";
import { joinIds, useLongPressProps, type LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

interface PressableState {
  isHovered: boolean;
  isPressed: boolean;
  isFocused: boolean;
  isFocusVisible: boolean;
  isDisabled: boolean;
}

interface Appearance {
  /** The appearance's classes for the current interaction state. */
  appearance: (state: PressableState) => string;
}

// Holding must not select text or open the system callout on touch devices.
const heldClassName = "select-none [-webkit-touch-callout:none]";

/**
 * A button that also responds to being held. React Aria's Button cannot take a
 * long press, so this composes the hooks itself.
 */
export function LongPressButton({
  appearance,
  className,
  children,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: ButtonProps & LongPressProps & Appearance) {
  const ref = useRef<HTMLButtonElement>(null);
  const { buttonProps, isPressed } = useButton(props, ref);
  const { hoverProps, isHovered } = useHover(props);
  const { focusProps, isFocused, isFocusVisible } = useFocusRing();

  const { longPressProps, describedBy, captureProps } = useLongPressProps({
    onLongPress,
    onLongPressRelease,
    longPressDescription,
    isDisabled: props.isDisabled,
    cancelledClick: "stop",
  });

  const state = {
    isHovered,
    isPressed,
    isFocused,
    isFocusVisible,
    isDisabled: props.isDisabled ?? false,
    isPending: false,
  };

  return (
    <button
      {...mergeProps(buttonProps, hoverProps, focusProps, longPressProps)}
      ref={ref}
      {...captureProps}
      onContextMenu={props.onContextMenu}
      aria-describedby={joinIds(props["aria-describedby"], describedBy)}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={props.isDisabled || undefined}
      className={cn(
        appearance(state),
        heldClassName,
        composeRenderProps(
          className,
          (className) => className,
        )({
          ...state,
          defaultClassName: undefined,
        }),
      )}
    >
      {composeRenderProps(children, (children) => children)({ ...state, defaultChildren: null })}
    </button>
  );
}

/** A link that also responds to being held; holding never navigates. */
export function LongPressLink({
  appearance,
  className,
  children,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: LinkProps & LongPressProps & Appearance) {
  const ref = useRef<HTMLAnchorElement>(null);
  const { linkProps, isPressed } = useLink(props, ref);
  const { hoverProps, isHovered } = useHover(props);
  const { focusProps, isFocused, isFocusVisible } = useFocusRing();

  const { longPressProps, describedBy, captureProps } = useLongPressProps({
    onLongPress,
    onLongPressRelease,
    longPressDescription,
    isDisabled: props.isDisabled,
    cancelledClick: "prevent",
  });

  const state = {
    isHovered,
    isPressed,
    isFocused,
    isFocusVisible,
    isDisabled: props.isDisabled ?? false,
    isCurrent: false,
  };

  return (
    <a
      {...mergeProps(linkProps, hoverProps, focusProps, longPressProps)}
      ref={ref}
      {...captureProps}
      onContextMenu={props.onContextMenu}
      aria-describedby={joinIds(props["aria-describedby"], describedBy)}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={props.isDisabled || undefined}
      className={cn(
        appearance(state),
        heldClassName,
        composeRenderProps(
          className,
          (className) => className,
        )({
          ...state,
          defaultClassName: undefined,
        }),
      )}
    >
      {composeRenderProps(children, (children) => children)({ ...state, defaultChildren: null })}
    </a>
  );
}
