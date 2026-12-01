import { use } from "react";
import { Link, composeRenderProps, type LinkProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressLink } from "./LongPressable.js";
import { cardClassName } from "./Card.styles.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A standalone card that navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead.
 */
export function CardLink({
  className,
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: LinkProps & LongPressProps) {
  const itemActions = use(ItemActionsContext);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressLink
        appearance={(state) => cn(cardClassName(state), itemActions?.pressableClassName)}
        onContextMenu={itemActions?.onContextMenu}
        className={className}
        {...longPress}
        {...props}
      />
    );
  }

  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, cardClassName(state), className),
      )}
      {...props}
    />
  );
}
