import * as React from "react";

import { alertVariants } from "./Alert.styles.js";
import { cn, type VariantProps } from "./utils.js";

function Alert({
  className,
  variant,
  announce = true,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & {
    /** Set to false inside a live region that already announces the change. */
    announce?: boolean;
  }) {
  return (
    <div
      data-slot="alert"
      role={announce ? "alert" : undefined}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Alert };

export { AlertDescription } from "./AlertDescription.js";

export { AlertTitle } from "./AlertTitle.js";
