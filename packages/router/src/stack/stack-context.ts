import { createContext, useContext } from "react";
import type { RoutePresentation } from "@trizum/router-core";

export const StackPresentationContext = createContext<RoutePresentation | undefined>(undefined);

/** How the stack presents the screen this component is in. `undefined` outside a stack. */
export function useStackPresentation() {
  return useContext(StackPresentationContext);
}

export const StackCoveredContext = createContext(false);

export function useStackCovered() {
  return useContext(StackCoveredContext);
}

export const StackAnimatedContext = createContext(false);

/**
 * Whether a driver animates the stack this component is in. Without one, screens swap at
 * once, and anything that plays its own enter and exit must keep doing so.
 */
export function useStackIsAnimated() {
  return useContext(StackAnimatedContext);
}
