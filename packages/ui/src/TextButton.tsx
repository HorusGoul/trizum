import {
  Button as AriaButton,
  composeRenderProps,
  type ButtonProps as AriaButtonProps,
} from "react-aria-components";
import { textLinkClassName } from "./TextButton.styles.js";
import { useActionProp, type AsyncAction } from "./useActionProp.js";
import { cn } from "./utils.js";

type TextButtonPressArgs = Parameters<NonNullable<AriaButtonProps["onPress"]>>;

/** An action written inline in prose that looks like a link. */
export function TextButton({
  className,
  isPending,
  onPress,
  pressAction,
  ...props
}: AriaButtonProps & { pressAction?: AsyncAction<TextButtonPressArgs> }) {
  const [isActionPending, onPressWithAction] = useActionProp<TextButtonPressArgs>({
    action: pressAction,
    onAction: onPress,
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
