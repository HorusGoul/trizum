// PROTOTYPE — throwaway. See ./README.md.

import { createContext } from "react";

/** How the stack entry a component renders in is presented. Undefined outside the stack. */
export const StackPresentationContext = createContext<"screen" | "modal" | undefined>(undefined);
