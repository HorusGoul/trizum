import { cn } from "./utils.js";

interface RowState {
  isHovered: boolean;
  isFocusVisible: boolean;
  isPressed: boolean;
}

/**
 * Row appearance shared by `RowButton` and `RowLink`. A row has no fill of its
 * own: the surface around it paints the background, so feedback is a
 * translucent tint and the focus indicator stays inside the row.
 */
export function rowClassName({ isHovered, isFocusVisible, isPressed }: RowState) {
  return cn(
    "w-full cursor-pointer text-start outline-hidden transition-[scale,background-color] duration-200 ease-in-out",
    "data-[focus-visible]:outline-solid data-[focus-visible]:outline-2 data-[focus-visible]:-outline-offset-2 data-[focus-visible]:outline-accent-500 dark:data-[focus-visible]:outline-accent-400",
    (isHovered || isFocusVisible) && "bg-neutral-950/5 dark:bg-white/10",
    isPressed && "bg-neutral-950/10 motion-safe:scale-[0.98] dark:bg-white/15",
    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
  );
}
