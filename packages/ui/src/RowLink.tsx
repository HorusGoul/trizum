import { useRef } from "react";
import { mergeProps, useFocusRing, useHover, useLink } from "react-aria";
import { composeRenderProps, Link, type LinkProps } from "react-aria-components";
import { rowClassName, type RowTone } from "./Row.styles.js";
import { joinIds, useLongPressProps, type LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

type RowLinkProps = LinkProps & { tone?: RowTone };

/**
 * A pressable region inside a surface that navigates. The caller owns layout,
 * padding, and radius.
 *
 * Pass `onLongPress` or `onLongPressRelease` for a row that also responds to
 * being held; holding never navigates. Such a row takes a plain `className`
 * and plain children.
 */
export function RowLink(props: RowLinkProps & LongPressProps) {
  if (props.onLongPress || props.onLongPressRelease) {
    return <LongPressRowLink {...props} />;
  }

  const { className, tone = "default", ...linkProps } = props;

  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, rowClassName(state, tone), className),
      )}
      {...linkProps}
    />
  );
}

// React Aria's Link cannot take a long press, so this path composes the hooks itself.
function LongPressRowLink({
  className,
  tone = "default",
  children,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: RowLinkProps & LongPressProps) {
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
    </a>
  );
}
