import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { LongPressButton } from "./LongPressable.js";
import { rowClassName, type RowTone } from "./Row.styles.js";
import { useIsHeldOpen } from "./useIsHeldOpen.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that performs an action. The caller owns
 * layout, padding, and radius. Use `RowLink` when it navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Decide that once per row: adding or removing the handlers later
 * replaces the element, which drops focus.
 */
export function RowButton({
  className,
  tone = "default",
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: ButtonProps & { tone?: RowTone } & LongPressProps) {
  const isHeldOpen = useIsHeldOpen(props.slot);

  if (onLongPress || onLongPressRelease) {
    return (
      <LongPressButton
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
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          rowClassName({ ...state, isPressed: state.isPressed && !isHeldOpen }, tone),
          className,
        ),
      )}
      {...props}
    />
  );
}
