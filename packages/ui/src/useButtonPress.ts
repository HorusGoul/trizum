import type { ButtonProps } from "react-aria-components";
import { playSound, type PressSound } from "./sounds.js";
import { useActionProp, type AsyncAction } from "./useActionProp.js";

type PressArgs = Parameters<NonNullable<ButtonProps["onPress"]>>;

export interface ButtonPressProps {
  onPress?: ButtonProps["onPress"];
  pressAction?: AsyncAction<PressArgs>;
  /** Immediate feedback on activation. For async confirmations, play a cue after success instead. */
  sound?: PressSound;
}

export function useButtonPress({ onPress, pressAction, sound }: ButtonPressProps) {
  return useActionProp<PressArgs>({
    action: pressAction,
    onAction: sound
      ? (event) => {
          playSound(sound);
          onPress?.(event);
        }
      : onPress,
  });
}
