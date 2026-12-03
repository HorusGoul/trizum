import { Link, composeRenderProps, type LinkProps } from "react-aria-components";
import { LongPressLink } from "./LongPressable.js";
import { rowClassName, type RowTone } from "./Row.styles.js";
import { usePressed } from "./usePressed.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that navigates. The caller owns layout,
 * padding, and radius.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Decide that once per row: adding or removing the handlers later
 * replaces the element, which drops focus.
 */
export function RowLink({
  className,
  tone = "default",
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: LinkProps & { tone?: RowTone } & LongPressProps) {
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  if (onLongPress || onLongPressRelease) {
    return (
      <LongPressLink
        appearance={(state) => rowClassName(state, tone)}
        className={className}
        onLongPress={onLongPress}
        onLongPressRelease={onLongPressRelease}
        longPressDescription={longPressDescription}
        {...props}
      />
    );
  }

  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, rowClassName({ ...state, isPressing }, tone), className),
      )}
      {...props}
      onPressChange={onPressChange}
    />
  );
}
