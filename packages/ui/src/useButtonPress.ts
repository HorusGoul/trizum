import type { ButtonProps } from "react-aria-components";
import { playSound, type PressSound } from "./sounds.js";
import { useActionProp, type AsyncAction } from "./useActionProp.js";

type PressArgs = Parameters<NonNullable<ButtonProps["onPress"]>>;

export interface PressProps {
  onPress?: ButtonProps["onPress"];
  /** Set to false for actions that play their own confirmation after success. */
  sound?: PressSound | false;
}

export interface ButtonPressProps extends PressProps {
  pressAction?: AsyncAction<PressArgs>;
}

export function withPressSound(
  onPress: PressProps["onPress"],
  sound: PressProps["sound"],
): PressProps["onPress"] {
  if (!sound) return onPress;

  return (event) => {
    playSound(sound);
    onPress?.(event);
  };
}

export function withButtonSound({
  onPress,
  pressAction,
  sound,
  type,
}: ButtonPressProps & Pick<ButtonProps, "type">) {
  // Context-driven triggers (e.g. menus) provide their own feedback.
  const defaultSound = type !== "submit" && (onPress || pressAction) ? "press" : false;

  return withPressSound(onPress, sound ?? defaultSound);
}

export function useButtonPress(props: ButtonPressProps & Pick<ButtonProps, "type">) {
  return useActionProp<PressArgs>({
    action: props.pressAction,
    onAction: withButtonSound(props),
  });
}
