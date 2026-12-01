import { use } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressButton } from "./LongPressable.js";
import { cardClassName } from "./Card.styles.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A standalone card that performs an action. Use `CardLink` when it navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead.
 */
export function CardButton({
  className,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: ButtonProps & LongPressProps) {
  const itemActions = use(ItemActionsContext);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressButton
        appearance={(state) => cn(cardClassName(state), itemActions?.pressableClassName)}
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
        cn(state.defaultClassName, cardClassName(state), className),
      )}
      {...props}
    />
  );
}
