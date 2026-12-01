import { createContext, type MouseEvent } from "react";
import type { LongPressProps } from "./useLongPressProps.js";

export interface ItemActionsContextValue {
  /** Opens the actions the way a touch user expects, as a sheet. */
  onLongPress: () => void;
  longPressDescription: string;
  /** Keeps the pressable's content clear of the actions button. */
  pressableClassName: string | undefined;
  /** Opens the actions on a right click. */
  onContextMenu: (event: MouseEvent) => void;
}

export const ItemActionsContext = createContext<ItemActionsContextValue | null>(null);

/**
 * A pressable inside `ItemActions` opens the actions on a long press, unless it
 * already has a long press of its own.
 */
export function resolveLongPress(
  { onLongPress, onLongPressRelease, longPressDescription }: LongPressProps,
  itemActions: ItemActionsContextValue | null,
): LongPressProps | null {
  if (onLongPress || onLongPressRelease) {
    return { onLongPress, onLongPressRelease, longPressDescription };
  }

  if (itemActions) {
    return {
      onLongPress: itemActions.onLongPress,
      longPressDescription: itemActions.longPressDescription,
    };
  }

  return null;
}
