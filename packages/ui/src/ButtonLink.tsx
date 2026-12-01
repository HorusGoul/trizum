import { composeRenderProps, Link, type LinkProps } from "react-aria-components";
import {
  buttonSizes,
  pillClassName,
  type ButtonColorScheme,
  type ButtonSize,
} from "./Button.styles.js";
import { cn } from "./utils.js";

/** Internal navigation that looks like `Button`. Use a native anchor for external URLs. */
export function ButtonLink({
  className,
  color = "transparent",
  size = "md",
  ...props
}: LinkProps & {
  color?: ButtonColorScheme;
  size?: ButtonSize;
}) {
  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          "flex w-full",
          buttonSizes[size],
          pillClassName(state, color),
          className,
        ),
      )}
      {...props}
    />
  );
}
