import { useRef } from "react";
import { mergeProps, useButton, useFocusRing, useHover } from "react-aria";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { rowClassName, type RowTone } from "./Row.styles.js";
import { joinIds, useLongPressProps, type LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

type RowButtonProps = ButtonProps & { tone?: RowTone };

/**
 * A pressable region inside a surface that performs an action. The caller owns
 * layout, padding, and radius. Use `RowLink` when it navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` for a row that also responds to
 * being held. Such a row takes a plain `className` and plain children.
 */
export function RowButton(props: RowButtonProps & LongPressProps) {
  if (props.onLongPress || props.onLongPressRelease) {
    return <LongPressRowButton {...props} />;
  }

  const { className, tone = "default", ...buttonProps } = props;

  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, rowClassName(state, tone), className),
      )}
      {...buttonProps}
    />
  );
}

// React Aria's Button cannot take a long press, so this path composes the hooks itself.
function LongPressRowButton({
  className,
  tone = "default",
  children,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: RowButtonProps & LongPressProps) {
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
      aria-describedby={joinIds(props["aria-describedby"], describedBy)}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={props.isDisabled || undefined}
      className={cn(
        rowClassName(state, tone),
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
