import { use } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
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
 * held. Inside `ItemActions`, holding opens the actions instead. Decide that
 * once per item: adding or removing a long press later replaces the element,
 * which drops focus.
 */
export function RowButton({
  className,
  tone = "default",
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  ...props
}: ButtonProps & { tone?: RowTone } & LongPressProps) {
  const itemActions = use(ItemActionsContext);
  const isHeldOpen = useIsHeldOpen(props.slot);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription, longPressPointerType },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressButton
        appearance={(state) => rowClassName(state, tone)}
        reservedClassName={itemActions?.pressableClassName}
        onContextMenu={itemActions?.onContextMenu}
        className={className}
        {...longPress}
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
