import type { CSSProperties } from "react";
import { WRAPPED_INK } from "#src/lib/wrappedShare.ts";

const { ink } = WRAPPED_INK;

/** The 2.5px ink keyline and hard offset shadow every printed object shares. */
export const INK_OUTLINE = "border-[2.5px] border-[#111111]";
export const INK_SHADOW = "shadow-[5px_5px_0_#111111]";
export const INK_SHADOW_SM = "shadow-[3px_3px_0_#111111]";

/**
 * Chunky printed pills for buttons on the stage. They paint their own ink in light and dark
 * app themes alike, because the poster never changes with the app theme.
 */
export const WRAPPED_PILL = {
  paper:
    "border-2 border-[#111111] bg-[#F6F2E9] font-bold text-[#111111] shadow-[3px_3px_0_#111111] dark:bg-[#F6F2E9] dark:text-[#111111]",
  ink: "border-2 border-[#111111] bg-[#111111] font-bold text-[#F6F2E9] shadow-[3px_3px_0_#111111] dark:bg-[#111111] dark:text-[#F6F2E9]",
} as const;

/**
 * Crisp ink outline painted behind the glyph fill plus a single hard offset shadow.
 * Uses `paint-order: stroke fill` + `-webkit-text-stroke` so outlines survive WebKit
 * `<foreignObject>` PNG export cleanly (unlike stacked multi-layer `text-shadow`s).
 */
export function posterTextStyle(depth = 4, stroke = 3.5): CSSProperties {
  return {
    WebkitTextStroke: `${stroke}px ${ink}`,
    paintOrder: "stroke fill",
    textShadow: `${depth}px ${depth}px 0 ${ink}`,
  };
}
