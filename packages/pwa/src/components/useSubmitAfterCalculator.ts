import { useEffect, useRef } from "react";

// Keyboard Save can run while the calculator owns a history entry. Wait for
// the editor route to resume before submitting, so Back reaches the opener.
export function useSubmitAfterCalculator(
  form: { handleSubmit: () => Promise<void> },
  activeCalculatorId: string | undefined,
  closeCalculator: (() => void) | undefined,
) {
  const pending = useRef(false);

  useEffect(() => {
    if (activeCalculatorId || !pending.current) return;

    pending.current = false;
    void form.handleSubmit();
  }, [activeCalculatorId, form]);

  return function submit() {
    if (pending.current) return;

    if (activeCalculatorId && closeCalculator) {
      pending.current = true;
      closeCalculator();

      return;
    }

    void form.handleSubmit();
  };
}
