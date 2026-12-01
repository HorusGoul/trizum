import {
  Tooltip as AriaTooltip,
  TooltipTrigger as AriaTooltipTrigger,
  composeRenderProps,
  type TooltipProps as AriaTooltipProps,
} from "react-aria-components";

import { cn } from "./utils.js";

const TooltipTrigger = AriaTooltipTrigger;

const Tooltip = ({ className, offset = 4, ...props }: AriaTooltipProps) => (
  <AriaTooltip
    offset={offset}
    className={composeRenderProps(className, (className) =>
      cn(
        "surface-overlay overlay-motion z-50 overflow-hidden rounded-2xl px-3 py-1.5 text-sm text-neutral-950 shadow-overlay [--overlay-enter-duration:125ms] [--overlay-exit-duration:125ms] [--overlay-motion-scale:0.97] dark:text-neutral-50",
        className,
      ),
    )}
    {...props}
  />
);

export { Tooltip, TooltipTrigger };
