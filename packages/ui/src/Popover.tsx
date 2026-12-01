import {
  Dialog as AriaDialog,
  type DialogProps as AriaDialogProps,
  DialogTrigger as AriaDialogTrigger,
  Popover as AriaPopover,
  type PopoverProps as AriaPopoverProps,
  composeRenderProps,
} from "react-aria-components";

import { cn } from "./utils.js";

const PopoverTrigger = AriaDialogTrigger;

const Popover = ({ className, offset = 4, ...props }: AriaPopoverProps) => (
  <AriaPopover
    offset={offset}
    className={composeRenderProps(className, (className) =>
      cn(
        /*
         * `w-max` sizes the popover to its content. Without it the width is
         * capped by the space to the right of wherever React Aria first places
         * it, and the popover visibly widens as it is repositioned.
         */
        "surface-overlay overlay-motion z-50 w-max max-w-[calc(100vw-1.5rem)] rounded-3xl text-neutral-950 shadow-overlay outline-hidden dark:text-neutral-50",
        className,
      ),
    )}
    {...props}
  />
);

function PopoverDialog({ className, ...props }: AriaDialogProps) {
  return <AriaDialog className={cn("p-4 outline outline-0", className)} {...props} />;
}

export { Popover, PopoverTrigger, PopoverDialog };
