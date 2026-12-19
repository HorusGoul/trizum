import {
  Button as AriaButton,
  composeRenderProps,
  type ButtonProps as AriaButtonProps,
} from "react-aria-components";
import { textLinkClassName } from "./TextButton.styles.js";
import { useButtonPress, type ButtonPressProps } from "./useButtonPress.js";
import { cn } from "./utils.js";

/** An action written inline in prose that looks like a link. */
export function TextButton({
  className,
  isPending,
  onPress,
  pressAction,
  sound,
  ...props
}: AriaButtonProps & ButtonPressProps) {
  const [isActionPending, onPressWithAction] = useButtonPress({
    onPress,
    pressAction,
    sound,
    type: props.type,
  });

  return (
    <AriaButton
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          "inline cursor-pointer",
          textLinkClassName,
          "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[pending]:opacity-50",
          className,
        ),
      )}
      isPending={isPending || isActionPending}
      onPress={onPressWithAction}
      {...props}
    />
  );
}
