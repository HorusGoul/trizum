import * as React from "react";
import { cn } from "./utils.js";

// A span, so the title is also valid inside `AlertButton`. The alert's grid lays it out as a block.
export function AlertTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="alert-title"
      className={cn(
        "col-start-2 min-h-4 font-medium tracking-tight text-pretty wrap-break-word",
        className,
      )}
      {...props}
    />
  );
}
