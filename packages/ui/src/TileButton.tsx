import { composeRenderProps } from "react-aria-components";
import type { ComponentProps } from "react";
import { Button } from "./Button.js";
import type { ButtonSize } from "./Button.styles.js";
import { cn } from "./utils.js";

const minHeights: Record<ButtonSize, string> = {
  xs: "min-h-8",
  sm: "min-h-9",
  md: "min-h-10",
  lg: "min-h-12",
};

/**
 * A filled control inside a surface with the field radius instead of the pill
 * radius: upload tiles, picker triggers, keypad keys, store rows. Takes the
 * same `color` and `pressAction` options as `Button`. `size` sets a minimum
 * height, so a tile grows with its content or its layout.
 */
export function TileButton({
  className,
  color = "neutral",
  size = "md",
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <Button
      color={color}
      size={size}
      className={composeRenderProps(className, (className) =>
        cn("h-auto rounded-2xl", minHeights[size], className),
      )}
      {...props}
    />
  );
}
