import { useRef } from "react";
import { mergeProps, useButton, useFocusRing, useHover, useLink } from "react-aria";
import { filterDOMProps } from "react-aria/filterDOMProps";
import { composeRenderProps, type ButtonProps, type LinkProps } from "react-aria-components";
import { joinIds, useLongPressProps, type LongPressProps } from "./useLongPressProps.js";
import { usePressed } from "./usePressed.js";
import { cn } from "./utils.js";

interface PressableState {
  isHovered: boolean;
  isPressed: boolean;
  isPressing: boolean;
  isFocused: boolean;
  isFocusVisible: boolean;
  isDisabled: boolean;
}

interface Appearance {
  /** The appearance's classes for the current interaction state. */
  appearance: (state: PressableState) => string;
  /** Classes the caller's own `className` must not override, such as space reserved for a sibling. */
  reservedClassName?: string;
}

// Holding must not select text or open the system callout on touch devices.
const heldClassName = "select-none [-webkit-touch-callout:none]";

/**
 * The DOM attributes and event handlers React Aria's own Button and Link pass
 * through, such as `lang` or `onClickCapture`, so adding a hold does not drop
 * them. Clicks stay with the press handling.
 */
function forwardedProps(props: ButtonProps | LinkProps) {
  const { onClick: _onClick, ...domProps } = filterDOMProps(props, { global: true });

  return domProps;
}

/**
 * A button that also responds to being held. React Aria's Button cannot take a
 * long press, so this composes the hooks itself and mirrors that component's
 * pending and disabled behavior.
 */
export function LongPressButton({
  appearance,
  reservedClassName,
  className,
  style,
  children,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  ...props
}: ButtonProps & LongPressProps & Appearance) {
  const ref = useRef<HTMLButtonElement>(null);
  const isPending = props.isPending ?? false;
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  // A pending button stays focusable but must not act, submit, or respond to a hold.
  const { buttonProps, isPressed } = useButton(
    isPending
      ? {
          ...props,
          type: "button",
          onPress: undefined,
          onPressStart: undefined,
          onPressEnd: undefined,
          onPressUp: undefined,
          onPressChange: undefined,
          onClick: undefined,
        }
      : { ...props, onPressChange },
    ref,
  );

  const { hoverProps, isHovered } = useHover({
    ...props,
    isDisabled: props.isDisabled || isPending,
  });

  const { focusProps, isFocused, isFocusVisible } = useFocusRing();

  const { longPressProps, describedBy, captureProps } = useLongPressProps({
    onLongPress,
    onLongPressRelease,
    longPressDescription,
    longPressPointerType,
    isDisabled: props.isDisabled || isPending,
    cancelledClick: "stop",
  });

  const state = {
    isHovered,
    isPressed: isPressed && !isPending,
    isPressing: isPressing && !isPending,
    isFocused,
    isFocusVisible,
    isDisabled: props.isDisabled ?? false,
    isPending,
  };

  return (
    <button
      {...mergeProps(
        forwardedProps(props),
        buttonProps,
        hoverProps,
        focusProps,
        longPressProps,
        captureProps,
      )}
      ref={ref}
      onContextMenu={props.onContextMenu}
      aria-describedby={joinIds(props["aria-describedby"], describedBy)}
      aria-disabled={isPending ? "true" : buttonProps["aria-disabled"]}
      data-hovered={isHovered || undefined}
      data-pressed={state.isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={props.isDisabled || undefined}
      data-pending={isPending || undefined}
      style={composeRenderProps(style, (style) => style)({ ...state, defaultStyle: {} })}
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
        reservedClassName,
      )}
    >
      {composeRenderProps(children, (children) => children)({ ...state, defaultChildren: null })}
    </button>
  );
}

/**
 * A link that also responds to being held; holding never navigates. Like React
 * Aria's Link, it renders a span when it is disabled or has no destination, so
 * it cannot be reached or followed.
 */
export function LongPressLink({
  appearance,
  reservedClassName,
  className,
  style,
  children,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  ...props
}: LinkProps & LongPressProps & Appearance) {
  const ref = useRef<HTMLAnchorElement & HTMLSpanElement>(null);
  const isAnchor = Boolean(props.href) && !props.isDisabled;
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  const { linkProps, isPressed } = useLink(
    isAnchor
      ? { ...props, onPressChange }
      : { ...props, elementType: "span", href: undefined, target: undefined, rel: undefined },
    ref,
  );

  const { hoverProps, isHovered } = useHover(props);
  const { focusProps, isFocused, isFocusVisible } = useFocusRing();

  const { longPressProps, describedBy, captureProps } = useLongPressProps({
    onLongPress,
    onLongPressRelease,
    longPressDescription,
    longPressPointerType,
    isDisabled: props.isDisabled,
    cancelledClick: "prevent",
  });

  const state = {
    isHovered,
    isPressed,
    isPressing,
    isFocused,
    isFocusVisible,
    isDisabled: props.isDisabled ?? false,
    isCurrent: Boolean(linkProps["aria-current"]),
  };

  const Element = isAnchor ? "a" : "span";

  return (
    <Element
      {...mergeProps(
        forwardedProps(props),
        linkProps,
        hoverProps,
        focusProps,
        longPressProps,
        captureProps,
      )}
      ref={ref}
      onContextMenu={props.onContextMenu}
      aria-describedby={joinIds(props["aria-describedby"], describedBy)}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={props.isDisabled || undefined}
      data-current={state.isCurrent || undefined}
      style={composeRenderProps(style, (style) => style)({ ...state, defaultStyle: {} })}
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
        reservedClassName,
      )}
    >
      {composeRenderProps(children, (children) => children)({ ...state, defaultChildren: null })}
    </Element>
  );
}
