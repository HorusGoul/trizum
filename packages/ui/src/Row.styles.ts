import { cn, pressMotion } from "./utils.js";

export type RowTone = "default" | "danger";

interface RowState {
  isHovered: boolean;
  isFocusVisible: boolean;
  isPressed: boolean;
  isPressing: boolean;
}

const tones: Record<RowTone, { base: string; focus: string; pressed: string; outline: string }> = {
  default: {
    base: "",
    focus: "bg-neutral-950/5 dark:bg-white/10",
    pressed: "bg-neutral-950/10 dark:bg-white/15",
    outline: "data-[focus-visible]:outline-accent-500 dark:data-[focus-visible]:outline-accent-400",
  },
  danger: {
    base: "text-rose-700 dark:text-rose-300",
    focus: "bg-rose-500/10 dark:bg-rose-400/10",
    pressed: "bg-rose-500/15 dark:bg-rose-400/15",
    outline: "data-[focus-visible]:outline-rose-500 dark:data-[focus-visible]:outline-rose-400",
  },
};

/**
 * Row appearance shared by `RowButton`, `RowLink`, and sheet rows. A row has no
 * fill of its own: the surface around it paints the background, so feedback is
 * a translucent tint and the focus indicator stays inside the row.
 */
export function rowClassName(
  { isHovered, isFocusVisible, isPressed, isPressing }: RowState,
  tone: RowTone = "default",
) {
  const toneStyles = tones[tone];

  return cn(
    "w-full cursor-pointer text-start outline-hidden",
    pressMotion,
    "data-[focus-visible]:outline-solid data-[focus-visible]:outline-2 data-[focus-visible]:-outline-offset-2",
    toneStyles.base,
    toneStyles.outline,
    (isHovered || isFocusVisible) && toneStyles.focus,
    isPressed && toneStyles.pressed,
    isPressing && "motion-safe:scale-[0.98]",
    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
  );
}
