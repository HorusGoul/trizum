import {
  use,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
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
  /** Plain text, so the menu can also match it as the user types. */
  label: string;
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
 *   focusable and shows itself when focused.
 * - Touch: holding the card or row opens a sheet.
 *
 * Wrap a single `CardButton`, `CardLink`, `RowButton`, or `RowLink`. The
 * component places and sizes the button and reserves room for it by default.
 */
export function ItemActions({
  actions,
  label,
  itemLabelId,
  title,
  longPressDescription,
  placement,
  clearance = "item",
  isOpen: isOpenProp,
  onOpenChange,
  onCloseEnd,
  className,
  children,
}: {
  actions: ItemAction[];
  /** Names the three-dot button and its menu, such as "Party actions". */
  label: string;
  /**
   * The id of the element that names the item. In a list, pass it so each
   * button reads as "Party actions, Camping weekend" and not just "Party actions".
   */
  itemLabelId?: string;
  /** Heading of the sheet, usually the item's name. */
  title: ReactNode;
  /** Tells assistive technology what holding does, such as "Long press for party actions". */
  longPressDescription: string;
  /** Where the button sits: `card` for cards, `row` or `row-start` (multi-line) for rows. */
  placement: keyof typeof buttonPlacements;
  /**
   * What stays clear of the button. `item` narrows the whole card or row.
   * `marked` narrows only what is wrapped in `ItemActionsSpace`, so text below
   * the button keeps the full width. `overlay` floats a raised button above
   * the content without reserving any space.
   */
  clearance?: "item" | "marked" | "overlay";
  /** Control the open state to also open the actions from elsewhere, such as pressing the item. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** Runs after the menu or sheet has finished closing, when focus can move safely. */
  onCloseEnd?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const buttonId = useId();
  const [isOpenState, setIsOpenState] = useState(false);
  const [requestedSurface, setRequestedSurface] = useState<"menu" | "sheet" | null>(null);
  const hasMouse = useMediaQuery("(hover: hover) and (pointer: fine)");
  const isOverlay = clearance === "overlay";
  const isOpen = isOpenProp ?? isOpenState;
  const defaultSurface = hasMouse ? "menu" : "sheet";
  const open = isOpen ? (requestedSurface ?? defaultSurface) : null;

  // A surface chosen for one opening must not carry over to the next. It is
  // dropped when the actions close, not while a parent that controls them is
  // still about to open them.
  const [wasOpen, setWasOpen] = useState(isOpen);

  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);

    if (!isOpen) setRequestedSurface(null);
  }

  // A list can hold many items, so each one mounts its sheet only once it has been needed.
  const [hasOpenedSheet, setHasOpenedSheet] = useState(false);

  if (open === "sheet" && !hasOpenedSheet) {
    setHasOpenedSheet(true);
  }

  function setOpen(surface: "menu" | "sheet" | null) {
    const willBeOpen = surface !== null;
    setRequestedSurface(surface);
    setIsOpenState(willBeOpen);

    if (willBeOpen !== isOpen) {
      onOpenChange?.(willBeOpen);
    }
  }

  if (actions.length === 0) {
    return children;
  }

  function openFromRightClick(event: MouseEvent) {
    // Route by the device that clicked: a mouse on a touch-first device still gets the menu.
    const pointerType =
      "pointerType" in event.nativeEvent ? event.nativeEvent.pointerType : undefined;

    if (pointerType ? pointerType !== "mouse" : !hasMouse) return;

    // Leave the browser's own menu for selected text, so part of it can be copied.
    const selection = event.currentTarget.ownerDocument.getSelection();

    if (selection && !selection.isCollapsed && selection.containsNode(event.currentTarget, true)) {
      return;
    }

    event.preventDefault();
    setOpen("menu");
  }

  return (
    <ItemActionsContext
      value={{
        onLongPress: () => setOpen("sheet"),
        longPressDescription,
        pressableClassName: hasMouse && clearance === "item" ? "pe-14" : undefined,
        spaceClassName: hasMouse && !isOverlay ? "pe-14" : undefined,
        onContextMenu: openFromRightClick,
      }}
    >
      <div className={cn("group/item-actions relative", className)}>
        {children}

        <IconButton
          ref={buttonRef}
          id={buttonId}
          icon="lucide.ellipsis-vertical"
          color={isOverlay ? "raised" : "transparent"}
          aria-label={label}
          aria-labelledby={itemLabelId ? `${buttonId} ${itemLabelId}` : undefined}
          aria-haspopup={hasMouse ? "menu" : "dialog"}
          aria-expanded={open !== null}
          onPress={() => setOpen(defaultSurface)}
          onKeyDown={(event) => {
            // A menu button also opens with the arrow keys.
            if (hasMouse && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              setOpen("menu");
            }
          }}
          className={cn(
            "absolute z-10 opacity-0 transition-opacity data-[focus-visible]:opacity-100",
            !isOverlay && "text-neutral-600 dark:text-neutral-400",
            buttonPlacements[placement],
            hasMouse
              ? "group-hover/item-actions:opacity-100"
              : // Touch users hold the item instead, so the button only shows for keyboard focus.
                "pointer-events-none data-[focus-visible]:pointer-events-auto",
            hasMouse && !isOverlay && "group-focus-within/item-actions:opacity-100",
            open === "menu" && "opacity-100",
            open === "menu" && !isOverlay && "bg-neutral-950/5 dark:bg-white/10",
          )}
        />

        <Popover
          triggerRef={buttonRef}
          placement="bottom end"
          aria-label={label}
          isOpen={open === "menu"}
          onOpenChange={(isMenuOpen) => {
            if (!isMenuOpen) setOpen(null);
          }}
        >
          <CloseEnd onCloseEnd={onCloseEnd} />
          <Menu
            aria-label={label}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- The menu opens without a MenuTrigger, so it must take focus itself.
            autoFocus="first"
            className="min-w-60"
            onClose={() => setOpen(null)}
          >
            {actions.map((action) => (
              <MenuItem
                key={action.key}
                textValue={action.label}
                isDisabled={action.isDisabled}
                onAction={action.onAction}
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

        {hasOpenedSheet ? (
          <ModalSheet
            isOpen={open === "sheet"}
            onOpenChange={(isSheetOpen) => {
              if (!isSheetOpen) setOpen(null);
            }}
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
                    onPress={() => {
                      setOpen(null);
                      action.onAction();
                    }}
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

/**
 * Content inside `ItemActions` that has to stay clear of the button: something
 * shown in place of the pressable, such as a field, or with `clearance="marked"`
 * the one line that sits beside the button. Use `as="span"` inside a pressable.
 */
export function ItemActionsSpace({
  as: Element = "div",
  className,
  ...props
}: ComponentProps<"div"> & { as?: "div" | "span" }) {
  const itemActions = use(ItemActionsContext);

  return <Element className={cn(className, itemActions?.spaceClassName)} {...props} />;
}

/** Reports that the popover and its focus scope have unmounted. */
function CloseEnd({ onCloseEnd }: { onCloseEnd?: () => void }) {
  const latestOnCloseEnd = useRef(onCloseEnd);
  const mounts = useRef(0);

  useEffect(() => {
    latestOnCloseEnd.current = onCloseEnd;
  });

  useEffect(() => {
    mounts.current += 1;
    const mount = mounts.current;

    return () => {
      // Strict Mode unmounts and remounts once on open; only a real unmount is a close.
      queueMicrotask(() => {
        if (mounts.current === mount) latestOnCloseEnd.current?.();
      });
    };
  }, []);

  return null;
}
