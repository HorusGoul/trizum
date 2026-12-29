import type { HistoryState } from "@trizum/router";
import { z } from "zod";

const fromLog = z.object({ expenseAddOpenedFromLog: z.literal(true) });

// The stack suspends the list while adding. Leave it a one-shot scroll target
// that survives that pause, without changing the URL or resetting scroll on edits.
let pending: { partyId: string; expenseId: string } | undefined;

export function requestExpenseReveal(state: HistoryState, partyId: string, expenseId: string) {
  if (!fromLog.safeParse(state).success) return false;

  pending = { partyId, expenseId };

  return true;
}

export function takeExpenseReveal(partyId: string) {
  if (pending?.partyId !== partyId) return;

  const { expenseId } = pending;
  pending = undefined;

  return expenseId;
}
