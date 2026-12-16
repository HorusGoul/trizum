import { createContext } from "react";

/** An invalid expression belongs to its field even when focus moves elsewhere in the form. */
export const CalculatorValidationContext = createContext<{
  invalidCalculatorId?: string;
  setInvalidCalculatorId: (id: string | undefined) => void;
} | null>(null);
