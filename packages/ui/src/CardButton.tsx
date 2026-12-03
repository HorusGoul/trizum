import { use } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressButton } from "./LongPressable.js";
import { cardClassName } from "./Card.styles.js";
import { useIsHeldOpen } from "./useIsHeldOpen.js";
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
  ...props
}: ButtonProps & LongPressProps) {
  const itemActions = use(ItemActionsContext);
  const isHeldOpen = useIsHeldOpen(props.slot);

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
      />
    );
  }

  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          cardClassName({ ...state, isPressed: state.isPressed && !isHeldOpen }),
          className,
        ),
      )}
      {...props}
    />
  );
}
