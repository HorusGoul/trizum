import type { Ref } from "react";
import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { pillClassName, type ButtonColorScheme } from "./Button.styles.js";
import { cn, type ClassName } from "./utils.js";
import { Icon, type IconProps } from "./Icon.js";
import { usePressed } from "./usePressed.js";
import { useActionProp, type AsyncAction } from "./useActionProp.js";

type IconButtonPressArgs = Parameters<NonNullable<ButtonProps["onPress"]>>;

export function IconButton({
  className,
  icon,
  color = "transparent",
  iconClassName,
  isPending,
  onPress,
  pressAction,
  ...props
}: Omit<ButtonProps, "children"> & {
  ref?: Ref<HTMLButtonElement>;
  icon: IconProps["icon"];
  iconClassName?: ClassName;
  color?: ButtonColorScheme;
  pressAction?: AsyncAction<IconButtonPressArgs>;
}) {
  const [isActionPending, onPressWithAction] = useActionProp<IconButtonPressArgs>({
    action: pressAction,
    onAction: onPress,
  });

  const isButtonPending = isPending || isActionPending;
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          "flex h-10 w-10",
          pillClassName(
            {
              ...state,
              isPressed: state.isPressed && !isButtonPending,
              isPressing: isPressing && !isButtonPending,
            },
            color,
            "grow",
          ),
          className,
        ),
      )}
      isPending={isButtonPending}
      onPress={onPressWithAction}
      {...props}
      onPressChange={onPressChange}
    >
      <Icon
        icon={isButtonPending ? "lucide.loader-circle" : icon}
        className={cn(iconClassName, isButtonPending && "animate-spin")}
      />
    </Button>
  );
}
