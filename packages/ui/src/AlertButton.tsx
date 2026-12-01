import type { ReactNode } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { alertVariants } from "./Alert.styles.js";
import { Icon } from "./Icon.js";
import { cn, focusRing, type VariantProps } from "./utils.js";

/**
 * An `Alert` the user can press to see more, such as the details behind a
 * status. Takes the same variants and the same `AlertTitle` and
 * `AlertDescription` children, and adds a trailing chevron.
 */
export function AlertButton({
  className,
  variant,
  children,
  ...props
}: Omit<ButtonProps, "children"> & VariantProps<typeof alertVariants> & { children: ReactNode }) {
  return (
    <Button
      data-slot="alert"
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          alertVariants({ variant }),
          "cursor-pointer touch-manipulation text-start outline-hidden transition-[filter] duration-200 ease-in-out has-[>svg]:grid-cols-[16px_1fr_16px]",
          focusRing,
          (state.isHovered || state.isFocusVisible) && "brightness-95 dark:brightness-110",
          state.isPressed && "brightness-90 dark:brightness-125",
          "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
          className,
        ),
      )}
      {...props}
    >
      {children}
      <Icon icon="lucide.chevron-right" className="col-start-3 row-start-1" />
    </Button>
  );
}
