import { composeRenderProps } from "react-aria-components";
import type { ComponentProps } from "react";
import { Button } from "./Button.js";
import { cn } from "./utils.js";

/**
 * A filled control inside a surface with the field radius instead of the pill
 * radius: upload tiles, picker triggers, store rows. Takes the same `color`
 * and `pressAction` options as `Button`; the caller owns its size and layout.
 */
export function TileButton({
  className,
  color = "neutral",
  ...props
}: Omit<ComponentProps<typeof Button>, "size">) {
  return (
    <Button
      color={color}
      className={composeRenderProps(className, (className) =>
        cn("h-auto min-h-10 rounded-2xl", className),
      )}
      {...props}
    />
  );
}
