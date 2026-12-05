import { cn, focusRing, pressMotion } from "./utils.js";

interface CardState {
  isHovered: boolean;
  isFocusVisible: boolean;
  isPressed: boolean;
  isPressing: boolean;
}

/** Card appearance shared by `CardButton` and `CardLink`. */
export function cardClassName({ isHovered, isFocusVisible, isPressed, isPressing }: CardState) {
  return cn(
    "surface flex w-full cursor-pointer items-start gap-4 rounded-3xl p-4 text-start text-neutral-950 outline-hidden dark:text-neutral-50",
    pressMotion,
    focusRing,
    (isHovered || isFocusVisible) && "bg-neutral-50 dark:bg-neutral-800",
    isPressed && "bg-neutral-100 dark:bg-neutral-700",
    isPressing && "motion-safe:scale-[0.97]",
    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
  );
}
