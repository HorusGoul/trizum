import type { Repo } from "@automerge/automerge-repo/slim";
import { clone } from "@opentf/std";
import { findExpenseById, type Expense } from "#src/models/expense.ts";
import type { Party, PartyExpenseChunk } from "#src/models/party.ts";
import { resolveExpenseChunkId } from "./expenseChunk.ts";
import { getExpenseEditorValues } from "./expenseEditor.ts";

// The new expense form records a single payer and cannot recreate a debt transfer.
function canDuplicateExpense(expense: Expense) {
  return !expense.isTransfer && Object.keys(expense.paidBy).length === 1;
}

export function getDuplicateExpenseLink(partyId: string, expense: Expense) {
  if (!canDuplicateExpense(expense)) return;

  return {
    to: "/party/$partyId/add",
    params: { partyId },
    search: { duplicate: expense.id },
  } as const;
}

export async function loadDuplicateExpense(repo: Repo, party: Party, expenseId: string) {
  if (!party.chunkRefs.length) return;

  const chunkId = await resolveExpenseChunkId(repo, party, expenseId);
  const chunk = await repo.find<PartyExpenseChunk>(chunkId);
  const [expense] = findExpenseById(chunk.doc().expenses, expenseId);

  if (!expense || !canDuplicateExpense(expense)) return;

  // Detach the saved fields from Automerge, ignoring any in-progress collaborative edit.
  return { ...clone(getExpenseEditorValues(expense)), paidAt: new Date() };
}
