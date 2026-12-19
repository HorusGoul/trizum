import { use } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressButton } from "./LongPressable.js";
import { cardClassName } from "./Card.styles.js";
import { withButtonSound, type PressProps } from "./useButtonPress.js";
import { usePressed } from "./usePressed.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A standalone card that performs an action. Use `CardLink` when it navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead. Decide that
 * once per item: adding or removing a long press later replaces the element,
 * which drops focus.
 */
export function CardButton({
  className,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  longPressPointerType,
  onPress,
  sound,
  ...props
}: ButtonProps & PressProps & LongPressProps) {
  const itemActions = use(ItemActionsContext);
  const handlePress = withButtonSound({ onPress, sound, type: props.type });
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription, longPressPointerType },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressButton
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
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, cardClassName({ ...state, isPressing }), className),
      )}
      {...props}
      onPress={handlePress}
      onPressChange={onPressChange}
    />
  );
}
