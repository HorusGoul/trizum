import { focusSheetRow } from "./focusSheetRow.js";
import { Overlay } from "react-aria";
import { use, type ReactNode } from "react";
import { RootMenuTriggerStateContext } from "react-aria-components";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetContent,
  ModalSheetSection,
  ModalSheetTitle,
} from "./ModalSheet.js";
import { Popover } from "./Popover.js";
import { useMediaQuery } from "./useMediaQuery.js";
import type { MenuProps, MenuItemProps } from "react-aria-components";
import { Menu as AriaMenu, MenuItem as AriaMenuItem } from "react-aria-components";
import { useActionProp, type AsyncAction } from "./useActionProp.js";
import { cn } from "./utils.js";

/** Keep React Aria's trigger, keyboard navigation and link handling on both surfaces. */
export function MenuSurface({
  children,
  label,
  title,
}: {
  children: ReactNode;
  label: string;
  title?: string;
}) {
  const state = use(RootMenuTriggerStateContext);
  const compact = useMediaQuery("(max-width: 767px)");

  if (!compact || !state)
    return (
      <Popover placement="bottom end" offset={8}>
        {children}
      </Popover>
    );

  return (
    // Overlay clears the trigger press context before it can reach every row.
    <Overlay disableFocusManagement>
      <ModalSheet
        aria-label={label}
        isOpen={state.isOpen}
        onOpenChange={(open) => state.setOpen(open)}
      >
        <ModalSheetHeader>
          {title && (
            <ModalSheetSection>
              <ModalSheetTitle>{title}</ModalSheetTitle>
            </ModalSheetSection>
          )}
        </ModalSheetHeader>
        <ModalSheetContent className="[&_[role=menuitem]]:px-safe-or-4 [&_[role=menuitem]]:sm:px-safe-or-5 [&_[role=menu]]:min-w-0 [&_[role=menu]]:p-0 [&_[role=menuitem]]:min-h-14 [&_[role=menuitem]>svg:first-child]:mr-4">
          <div
            ref={
              state.isOpen
                ? (node) => focusSheetRow(node, state.focusStrategy === "last")
                : undefined
            }
          >
            {children}
          </div>
        </ModalSheetContent>
      </ModalSheet>
    </Overlay>
  );
}

export function Menu<T extends object>({ className, ...props }: MenuProps<T>) {
  return (
    <AriaMenu
      className={cn(
        "max-h-[inherit] min-w-40 overflow-auto rounded-[inherit] p-2 outline-hidden",
        className,
      )}
      {...props}
    />
  );
}

export function MenuItem<T extends object>({
  className,
  isDisabled,
  menuAction,
  onAction,
  ...props
}: MenuItemProps<T> & { menuAction?: AsyncAction }) {
  const [isPending, runAction] = useActionProp({
    action: menuAction,
    onAction,
  });

  return (
    <AriaMenuItem
      className={({ defaultClassName, isPressed, isHovered, isFocusVisible }) =>
        cn(
          defaultClassName,
          className,
          "flex min-h-11 cursor-pointer select-none items-center wrap-anywhere [&>svg]:shrink-0 rounded-2xl bg-neutral-950/0 px-3 py-3 outline-hidden transition-all dark:bg-white/0",
          (isFocusVisible || isHovered) && "bg-neutral-950/5 dark:bg-white/10",
          isPressed && !isPending && "bg-neutral-950/10 dark:bg-white/15",
          "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        )
      }
      isDisabled={isDisabled || isPending}
      onAction={runAction}
      {...props}
    />
  );
}
