import { use } from "react";
import { Link, composeRenderProps, type LinkProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressLink } from "./LongPressable.js";
import { cardClassName } from "./Card.styles.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { withPressSound } from "./useButtonPress.js";
import { usePressed } from "./usePressed.js";
import { cn } from "./utils.js";

/**
 * A standalone card that navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead. Decide that
 * once per item: adding or removing a long press later replaces the element,
 * which drops focus.
 */
export function CardLink({
  className,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  onPress,
  ...props
}: LinkProps & LongPressProps) {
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
        appearance={(state) => cardClassName(state)}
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
        cn(state.defaultClassName, cardClassName({ ...state, isPressing }), className),
      )}
      {...props}
      onPress={handlePress}
      onPressChange={onPressChange}
    />
  );
}
