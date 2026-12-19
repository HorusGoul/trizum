import {
  Button as AriaButton,
  composeRenderProps,
  type ButtonProps as AriaButtonProps,
} from "react-aria-components";
import {
  buttonSizes,
  pillClassName,
  type ButtonColorScheme,
  type ButtonSize,
} from "./Button.styles.js";
import { Icon } from "./Icon.js";
import { useButtonPress, type ButtonPressProps } from "./useButtonPress.js";
import { usePressed } from "./usePressed.js";
import { cn } from "./utils.js";

export function Button({
  className,
  color = "transparent",
  size = "md",
  children,
  isPending,
  onPress,
  pressAction,
  sound,
  ...props
}: AriaButtonProps &
  ButtonPressProps & {
    color?: ButtonColorScheme;
    size?: ButtonSize;
  }) {
  const [isActionPending, onPressWithAction] = useButtonPress({
    onPress,
    pressAction,
    sound,
    type: props.type,
  });

  const isButtonPending = isPending || isActionPending;
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  return (
    <AriaButton
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          "relative flex w-full",
          buttonSizes[size],
          pillClassName(
            {
              ...state,
              isPressed: state.isPressed && !isButtonPending,
              isPressing: isPressing && !isButtonPending,
            },
            color,
          ),
          className,
        ),
      )}
      isPending={isButtonPending}
      onPress={onPressWithAction}
      {...props}
      onPressChange={onPressChange}
    >
      {composeRenderProps(children, (children, renderProps) => (
        <>
          <span className={cn("contents", renderProps.isPending && "invisible")}>{children}</span>
          {renderProps.isPending ? (
            <span aria-hidden className="absolute inset-0 flex items-center justify-center">
              <Icon icon="lucide.loader-circle" className="size-4 animate-spin" />
            </span>
          ) : null}
        </>
      ))}
    </AriaButton>
  );
}
