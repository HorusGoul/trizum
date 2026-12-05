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
    focus: "before:bg-neutral-950/5 dark:before:bg-white/10",
    pressed: "before:bg-neutral-950/10 dark:before:bg-white/15",
    outline: "data-[focus-visible]:outline-accent-500 dark:data-[focus-visible]:outline-accent-400",
  },
  danger: {
    base: "text-rose-700 dark:text-rose-300",
    focus: "before:bg-rose-500/10 dark:before:bg-rose-400/10",
    pressed: "before:bg-rose-500/15 dark:before:bg-rose-400/15",
    outline: "data-[focus-visible]:outline-rose-500 dark:data-[focus-visible]:outline-rose-400",
  },
};

// The tint sits on a layer behind the content. While the row scales down on press,
// the layer scales up by the inverse (1 / 0.98), so the tinted area never shrinks
// away from the edges of the surface around it.
const tintLayer =
  "before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:transition-[scale,background-color] before:duration-160 before:ease-out-strong";

/**
 * Row appearance shared by `RowButton`, `RowLink`, and sheet rows. A row has no
 * fill of its own: the surface around it paints the background, so feedback is
 * a translucent tint and the focus indicator stays inside the row. Only the
 * content scales on press; the tint keeps covering the whole row.
 */
export function rowClassName(
  { isHovered, isFocusVisible, isPressed, isPressing }: RowState,
  tone: RowTone = "default",
) {
  const toneStyles = tones[tone];

  return cn(
    "relative isolate w-full cursor-pointer text-start outline-hidden",
    pressMotion,
    tintLayer,
    "data-[focus-visible]:outline-solid data-[focus-visible]:outline-2 data-[focus-visible]:-outline-offset-2",
    toneStyles.base,
    toneStyles.outline,
    (isHovered || isFocusVisible) && toneStyles.focus,
    isPressed && toneStyles.pressed,
    isPressing && "motion-safe:scale-[0.98] motion-safe:before:scale-[1.0204]",
    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
  );
}
