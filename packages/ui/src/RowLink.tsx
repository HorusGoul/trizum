import { composeRenderProps, Link, type LinkProps } from "react-aria-components";
import { rowClassName } from "./Row.styles.js";
import { cn } from "./utils.js";

/**
 * A pressable region inside a surface that navigates inside the app. The caller
 * owns layout, padding, and radius. Use a native anchor for external URLs.
 */
export function RowLink({ className, ...props }: LinkProps) {
  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, rowClassName(state), className),
      )}
      {...props}
    />
  );
}
