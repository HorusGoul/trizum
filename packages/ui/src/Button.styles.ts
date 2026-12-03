import { fieldSurface } from "./fields/Field.styles.js";
import { cn, focusRing, growPressMotion, pressMotion } from "./utils.js";

export type ButtonColorScheme =
  | "transparent"
  | "neutral"
  | "neutral-strong"
  | "accent"
  | "danger"
  | "input-like"
  | "raised";

export type ButtonSize = "sm" | "md" | "lg";

const colorSchemes: Record<ButtonColorScheme, { base: string; focus: string; pressed: string }> = {
  transparent: {
    base: "bg-neutral-950/0 dark:bg-white/0",
    focus: "bg-neutral-950/5 dark:bg-white/10",
    pressed: "bg-neutral-950/10 dark:bg-white/15",
  },
  neutral: {
    base: "bg-neutral-950/5 text-neutral-950 dark:bg-white/10 dark:text-neutral-50",
    focus: "bg-neutral-950/10 dark:bg-white/15",
    pressed: "bg-neutral-950/15 dark:bg-white/20",
  },
  "neutral-strong": {
    base: "bg-neutral-950/10 text-neutral-950 dark:bg-white/15 dark:text-neutral-50",
    focus: "bg-neutral-950/15 dark:bg-white/20",
    pressed: "bg-neutral-950/20 dark:bg-white/25",
  },
  accent: {
    base: "bg-accent-500 text-white dark:bg-accent-500 dark:text-white",
    focus: "bg-accent-600 dark:bg-accent-600",
    pressed: "bg-accent-700 dark:bg-accent-700",
  },
  danger: {
    base: "bg-danger-500 text-danger-50 dark:bg-danger-500 dark:text-danger-50",
    focus: "bg-danger-600 dark:bg-danger-600",
    pressed: "bg-danger-700 dark:bg-danger-700",
  },
  "input-like": {
    base: fieldSurface,
    focus: "bg-neutral-50 dark:bg-white/15",
    pressed: "bg-neutral-100 dark:bg-white/20",
  },
  raised: {
    base: "shadow-raised bg-(--surface-overlay-fill) text-neutral-950 dark:text-neutral-50",
    focus: "bg-neutral-100 dark:bg-neutral-700",
    pressed: "bg-neutral-200 dark:bg-neutral-600",
  },
};

export const buttonSizes: Record<ButtonSize, string> = {
  sm: "h-9 text-sm",
  md: "h-10",
  lg: "h-12",
};

interface PillState {
  isHovered: boolean;
  isFocusVisible: boolean;
  /** Pressed, or holding open the menu or popover it triggers. Drives the tint. */
  isPressed: boolean;
  /** Physically pressed. Drives the scale. */
  isPressing: boolean;
}

/** Pill appearance shared by `Button`, `IconButton`, and `ButtonLink`. */
export function pillClassName(
  { isHovered, isFocusVisible, isPressed, isPressing }: PillState,
  color: ButtonColorScheme,
  press: "shrink" | "grow" = "shrink",
) {
  const colorStyles = colorSchemes[color];

  return cn(
    "cursor-pointer touch-manipulation select-none items-center justify-center rounded-full outline-hidden",
    press === "grow" ? growPressMotion(isPressing) : pressMotion,
    colorStyles.base,
    focusRing,
    (isHovered || isFocusVisible) && colorStyles.focus,
    isPressed && colorStyles.pressed,
    press === "shrink" && isPressing && "motion-safe:scale-[0.97]",
    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
  );
}
