import type { MenuProps, MenuItemProps, MenuTriggerProps } from "react-aria-components";
import {
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuTrigger as AriaMenuTrigger,
} from "react-aria-components";
import { playSound } from "./sounds.js";
import { useActionProp, type AsyncAction } from "./useActionProp.js";
import { cn } from "./utils.js";

// A mouse opens a menu on press start, before a button press can complete.
export function MenuTrigger({ onOpenChange, ...props }: MenuTriggerProps) {
  return (
    <AriaMenuTrigger
      {...props}
      onOpenChange={(open) => {
        if (open) playSound("press");
        onOpenChange?.(open);
      }}
    />
  );
}

/**
 * The list of actions inside a `Popover`. The popover owns the surface, the
 * shadow, and the open and close motion.
 */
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
    onAction: props.href
      ? () => {
          playSound("navigate");
          onAction?.();
        }
      : onAction,
  });

  return (
    <AriaMenuItem
      className={({ defaultClassName, isPressed, isHovered, isFocusVisible }) =>
        cn(
          defaultClassName,
          className,
          "flex cursor-pointer select-none items-center rounded-2xl bg-neutral-950/0 px-3 py-3 outline-hidden transition-all dark:bg-white/0",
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
