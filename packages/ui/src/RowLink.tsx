import { use } from "react";
import { Link, composeRenderProps, type LinkProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressLink } from "./LongPressable.js";
import { rowClassName, type RowTone } from "./Row.styles.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that navigates. The caller owns layout,
 * padding, and radius.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead.
 */
export function RowLink({
  className,
  tone = "default",
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: LinkProps & { tone?: RowTone } & LongPressProps) {
  const itemActions = use(ItemActionsContext);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressLink
        appearance={(state) => cn(rowClassName(state, tone), itemActions?.pressableClassName)}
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
        cn(state.defaultClassName, rowClassName(state, tone), className),
      )}
      {...props}
    />
  );
}
