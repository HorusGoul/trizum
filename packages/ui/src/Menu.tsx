import { Overlay } from "react-aria";
import { use, type ReactNode } from "react";
import { RootMenuTriggerStateContext } from "react-aria-components";
import { ModalSheet, ModalSheetHeader, ModalSheetContent } from "./ModalSheet.js";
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
  placement = "bottom end",
}: {
  children: ReactNode;
  label: string;
  placement?: "top end" | "bottom end";
}) {
  const state = use(RootMenuTriggerStateContext);
  const compact = useMediaQuery("(max-width: 767px)");

  if (!compact || !state)
    return (
      <Popover placement={placement} offset={8}>
        {children}
      </Popover>
    );

  const focusStrategy = state.focusStrategy;

  function focusMenu(menu: HTMLDivElement | null) {
    if (!menu) return;

    // Reduced motion can finish before the sheet has painted its visible frame.
    // Wait for that frame, and stop if the user has already focused a row.
    const deadline = performance.now() + 1500;
    let frame: number;

    function focusVisibleRow(container: HTMLDivElement) {
      if (container.contains(document.activeElement)) return;

      const rows = container.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])',
      );

      const target = rows[focusStrategy === "last" ? rows.length - 1 : 0];

      if (target && getComputedStyle(target).visibility === "visible") {
        target.focus({ preventScroll: true });
      }

      if (!container.contains(document.activeElement) && performance.now() < deadline) {
        frame = requestAnimationFrame(() => focusVisibleRow(container));
      }
    }

    frame = requestAnimationFrame(() => focusVisibleRow(menu));

    return () => cancelAnimationFrame(frame);
  }

  return (
    // Overlay clears the trigger press context before it can reach every row.
    <Overlay disableFocusManagement>
      <ModalSheet
        aria-label={label}
        isOpen={state.isOpen}
        onOpenChange={(open) => state.setOpen(open)}
      >
        <ModalSheetHeader />
        <ModalSheetContent className="px-safe-offset-2 [&_[role=menu]]:min-w-0 [&_[role=menuitem]]:min-h-12">
          <div ref={state.isOpen ? focusMenu : undefined}>{children}</div>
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
