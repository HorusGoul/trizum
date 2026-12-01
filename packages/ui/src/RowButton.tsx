import { use } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { ItemActionsContext, resolveLongPress } from "./itemActionsContext.js";
import { LongPressButton } from "./LongPressable.js";
import { rowClassName, type RowTone } from "./Row.styles.js";
import type { LongPressProps } from "./useLongPressProps.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that performs an action. The caller owns
 * layout, padding, and radius. Use `RowLink` when it navigates.
 *
 * Pass `onLongPress` or `onLongPressRelease` when it also responds to being
 * held. Inside `ItemActions`, holding opens the actions instead.
 */
export function RowButton({
  className,
  tone = "default",
  onLongPress,
  onLongPressRelease,
  longPressDescription,
  ...props
}: ButtonProps & { tone?: RowTone } & LongPressProps) {
  const itemActions = use(ItemActionsContext);

  const longPress = resolveLongPress(
    { onLongPress, onLongPressRelease, longPressDescription },
    itemActions,
  );

  if (longPress) {
    return (
      <LongPressButton
        appearance={(state) => cn(rowClassName(state, tone), itemActions?.pressableClassName)}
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
        cn(state.defaultClassName, rowClassName(state, tone), className),
      )}
      {...props}
    />
  );
}
