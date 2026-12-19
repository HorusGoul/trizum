import { use } from "react";
import { Link, composeRenderProps, type LinkProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressLink } from "./LongPressable.js";
import { rowClassName, type RowTone } from "./Row.styles.js";
import { withPressSound } from "./useButtonPress.js";
import { usePressed } from "./usePressed.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that navigates. The caller owns layout,
 * padding, and radius.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead. Decide that
 * once per item: adding or removing a long press later replaces the element,
 * which drops focus.
 */
export function RowLink({
  className,
  tone = "default",
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  onPress,
  ...props
}: LinkProps & { tone?: RowTone } & LongPressProps) {
  const itemActions = use(ItemActionsContext);
  const handlePress = withPressSound(onPress, "navigate");
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription, longPressPointerType },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressLink
        appearance={(state) => rowClassName(state, tone)}
        reservedClassName={itemActions?.pressableClassName}
        onContextMenu={itemActions?.onContextMenu}
        className={className}
        {...longPress}
        {...props}
        onPress={handlePress}
      />
    );
  }

  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, rowClassName({ ...state, isPressing }, tone), className),
      )}
      {...props}
      onPress={handlePress}
      onPressChange={onPressChange}
    />
  );
}
