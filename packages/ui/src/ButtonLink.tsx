import { composeRenderProps, Link, type LinkProps } from "react-aria-components";
import {
  buttonSizes,
  pillClassName,
  type ButtonColorScheme,
  type ButtonSize,
} from "./Button.styles.js";
import { withPressSound } from "./useButtonPress.js";
import { usePressed } from "./usePressed.js";
import { cn } from "./utils.js";

/** Internal navigation that looks like `Button`. Use a native anchor for external URLs. */
export function ButtonLink({
  className,
  color = "transparent",
  size = "md",
  onPress,
  ...props
}: LinkProps & {
  color?: ButtonColorScheme;
  size?: ButtonSize;
}) {
  const handlePress = withPressSound(onPress, "navigate");
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          "flex w-full",
          buttonSizes[size],
          pillClassName({ ...state, isPressing }, color),
          className,
        ),
      )}
      {...props}
      onPress={handlePress}
      onPressChange={onPressChange}
    />
  );
}
