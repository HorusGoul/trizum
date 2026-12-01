import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { MenuTrigger } from "react-aria-components";
import { Icon, type IconProps } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import { ItemActionsContext } from "./itemActionsContext.js";
import { Menu, MenuItem } from "./Menu.js";
import {
  ModalSheet,
  ModalSheetAction,
  ModalSheetActions,
  ModalSheetContent,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "./ModalSheet.js";
import { Popover } from "./Popover.js";
import { useMediaQuery } from "./useMediaQuery.js";
import { cn } from "./utils.js";

export interface ItemAction {
  key: string;
  icon: IconProps["icon"];
  label: ReactNode;
  onAction: () => void;
  tone?: "default" | "danger";
  isDisabled?: boolean;
}

const buttonPlacements = {
  card: "top-3 right-3",
  row: "top-1/2 right-2 -translate-y-1/2",
  "row-start": "top-1 right-2",
};

/**
 * Secondary actions for the card or row inside it. The actions are declared
 * once and reached the way each input expects:
 *
 * - Mouse: a three-dot button appears on hover and opens a menu. A right click
 *   opens the same menu.
 * - Keyboard and assistive technology: the three-dot button is always
 *   focusable.
 * - Touch: holding the card or row opens a sheet.
 *
 * Wrap a single `CardButton`, `CardLink`, `RowButton`, or `RowLink`. The
 * component places and sizes the button and keeps the content clear of it.
 */
export function ItemActions({
  actions,
  label,
  title,
  longPressDescription,
  placement,
  isOpen: isOpenProp,
  onOpenChange,
  onCloseEnd,
  className,
  children,
}: {
  actions: ItemAction[];
  /** Names the three-dot button and its menu, such as "Party actions". */
  label: string;
  /** Heading of the sheet, usually the item's name. */
  title: ReactNode;
  /** Tells assistive technology what holding does, such as "Long press for party actions". */
  longPressDescription: string;
  /** Where the button sits: `card` for cards, `row` or `row-start` (multi-line) for rows. */
  placement: keyof typeof buttonPlacements;
  /** Control the open state to also open the actions from elsewhere, such as pressing the item. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** Runs after the menu or sheet has finished closing, when focus can move safely. */
  onCloseEnd?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const [isOpenState, setIsOpenState] = useState(false);
  const [requestedSurface, setRequestedSurface] = useState<"menu" | "sheet" | null>(null);
  const hasMouse = useMediaQuery("(hover: hover) and (pointer: fine)");
  const isOpen = isOpenProp ?? isOpenState;
  const defaultSurface = hasMouse ? "menu" : "sheet";
  const open = isOpen ? (requestedSurface ?? defaultSurface) : null;

  // A list can hold many items, so each one mounts its sheet only once it has been needed.
  const [hasOpenedSheet, setHasOpenedSheet] = useState(false);

  if (open === "sheet" && !hasOpenedSheet) {
    setHasOpenedSheet(true);
  }

  function setOpen(surface: "menu" | "sheet" | null) {
    setRequestedSurface(surface);
    setIsOpenState(surface !== null);
    onOpenChange?.(surface !== null);
  }

  if (actions.length === 0) {
    return children;
  }

  function run(action: ItemAction) {
    setOpen(null);
    action.onAction();
  }

  return (
    <ItemActionsContext
      value={{
        onLongPress: () => setOpen("sheet"),
        longPressDescription,
        pressableClassName: hasMouse ? "pe-14" : undefined,
        onContextMenu: (event) => {
          if (hasMouse) {
            event.preventDefault();
            setOpen("menu");
          }
        },
      }}
    >
      <div className={cn("group/item-actions relative", className)}>
        {children}

        <MenuTrigger
          isOpen={open === "menu"}
          onOpenChange={(isOpen) => setOpen(isOpen ? defaultSurface : null)}
        >
          <IconButton
            icon="lucide.ellipsis-vertical"
            aria-label={label}
            className={cn(
              "absolute z-10 text-neutral-600 transition-opacity dark:text-neutral-400",
              buttonPlacements[placement],
              hasMouse
                ? "opacity-0 group-focus-within/item-actions:opacity-100 group-hover/item-actions:opacity-100"
                : // Touch users hold the item instead; the button stays for assistive technology.
                  "pointer-events-none opacity-0",
              open === "menu" && "bg-neutral-950/5 opacity-100 dark:bg-white/10",
            )}
          />
          <Popover placement="bottom end">
            <CloseEnd onCloseEnd={onCloseEnd} />
            <Menu aria-label={label} className="min-w-60">
              {actions.map((action) => (
                <MenuItem
                  key={action.key}
                  isDisabled={action.isDisabled}
                  onAction={() => run(action)}
                >
                  <Icon icon={action.icon} width={20} height={20} className="mr-3" />
                  <span
                    className={cn(
                      "h-3.5 leading-none",
                      action.tone === "danger" && "text-rose-700 dark:text-rose-300",
                    )}
                  >
                    {action.label}
                  </span>
                </MenuItem>
              ))}
            </Menu>
          </Popover>
        </MenuTrigger>

        {hasOpenedSheet ? (
          <ModalSheet
            isOpen={open === "sheet"}
            onOpenChange={(isOpen) => setOpen(isOpen ? "sheet" : null)}
            onCloseEnd={onCloseEnd}
          >
            <ModalSheetHeader>
              <ModalSheetSection>
                <ModalSheetTitle className="line-clamp-2">{title}</ModalSheetTitle>
              </ModalSheetSection>
            </ModalSheetHeader>

            <ModalSheetContent>
              <ModalSheetActions>
                {actions.map((action) => (
                  <ModalSheetAction
                    key={action.key}
                    icon={action.icon}
                    tone={action.tone}
                    isDisabled={action.isDisabled}
                    onPress={() => run(action)}
                  >
                    {action.label}
                  </ModalSheetAction>
                ))}
              </ModalSheetActions>
            </ModalSheetContent>
          </ModalSheet>
        ) : null}
      </div>
    </ItemActionsContext>
  );
}

/** Reports that the popover and its focus scope have unmounted. */
function CloseEnd({ onCloseEnd }: { onCloseEnd?: () => void }) {
  const finishClose = useEffectEvent(() => onCloseEnd?.());
  useEffect(() => () => finishClose(), []);

  return null;
}
