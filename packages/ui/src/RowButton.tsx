import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { rowClassName } from "./Row.styles.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that performs an action. The caller owns
 * layout, padding, and radius. Use `RowLink` when it navigates.
 */
export function RowButton({ className, ...props }: ButtonProps) {
  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, rowClassName(state), className),
      )}
      {...props}
    />
  );
}
