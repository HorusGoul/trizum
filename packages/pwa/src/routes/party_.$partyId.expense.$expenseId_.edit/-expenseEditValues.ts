import type { ExpenseEditorFormValues } from "#src/components/ExpenseEditor.tsx";
import { getExpenseConversionFields } from "#src/lib/currencyConversion.ts";
import { convertToUnits } from "#src/lib/expenses.ts";
import { patchMutate } from "#src/lib/patchMutate.ts";
import {
  calculateExpenseHash,
  getExpenseTotalAmount,
  getExpenseTransferFields,
  type Expense,
} from "#src/models/expense.ts";
import type { PartyExpenseChunk } from "#src/models/party.ts";
import type { DocHandle } from "@automerge/automerge-repo/slim";
import { diff } from "@opentf/obj-diff";
import { clone } from "@opentf/std";

import { editSessionDuration as TIME_TO_DISCARD_EDIT_COPY } from "#src/models/timeline.ts";

export function getExpenseEditValues(expense: Expense, now = Date.now()) {
  const currentExpense = shouldUseEditCopy(expense, now) ? expense.__editCopy : expense;

  return {
    name: currentExpense.name,
    amount: getExpenseTotalAmount(currentExpense) / 100,
    paidAt: currentExpense.paidAt,
    paidBy: Object.keys(currentExpense.paidBy)[0],
    shares: currentExpense.shares,
    photos: currentExpense.photos,
    originalAmount: currentExpense.originalAmount ?? null,
    exchangeRate: currentExpense.exchangeRate ?? null,
  };
}

export function createExpenseFromEditValues(
  expense: Pick<Expense, "id" | "isTransfer" | "transferKind">,
  values: ExpenseEditorFormValues,
): Omit<Expense, "__hash"> {
  const shares: Expense["shares"] = {};

  Object.entries(values.shares).forEach(([participantId, share]) => {
    shares[participantId] = share;
  });

  return {
    id: expense.id,
    name: values.name,
    paidAt: values.paidAt,
    paidBy: { [values.paidBy]: convertToUnits(values.amount) },
    ...getExpenseConversionFields(values),
    ...getExpenseTransferFields(expense),
    shares,
    photos: values.photos,
  };
}

export function applyExpenseEditDraftChange(
  handle: DocHandle<PartyExpenseChunk>,
  expenseId: Expense["id"],
  previousValues: ExpenseEditorFormValues,
  currentValues: ExpenseEditorFormValues,
  now = new Date(),
  actorId?: string,
) {
  handle.change((chunk) => {
    const entry = chunk.expenses.find((e) => e.id === expenseId);

    if (!entry) {
      return;
    }

    const patches = diff(
      createExpenseFromEditValues(entry, previousValues),
      createExpenseFromEditValues(entry, currentValues),
    );

    if (patches.length === 0) {
      return;
    }

    const editCopy = getOrCreateExpenseEditCopy(entry, now.getTime());

    if (actorId) {
      entry.__editCopyContributors ??= {};
      entry.__editCopyContributors[actorId] = true;
    }

    patchMutate(editCopy, patches);
    editCopy.__hash = calculateExpenseHash(editCopy);
    entry.__editCopyLastUpdatedAt = now;
  });
}

export function getExpenseEditHash(expense: Expense, now = Date.now()) {
  return shouldUseEditCopy(expense, now) ? expense.__editCopy.__hash : expense.__hash;
}

export function getOrCreateExpenseEditCopy(expense: Expense, now = Date.now()) {
  if (shouldUseEditCopy(expense, now)) {
    return expense.__editCopy;
  }

  const editCopy = clone(expense);
  delete editCopy.__editCopy;
  delete editCopy.__editCopyLastUpdatedAt;
  delete editCopy.__editCopyContributors;
  expense.__editCopyContributors = {};
  expense.__editCopy = editCopy;

  return expense.__editCopy;
}

function shouldUseEditCopy(
  expense: Expense,
  now: number,
): expense is Expense & { __editCopy: Omit<Expense, "__editCopy"> } {
  if (!expense.__editCopy || !expense.__editCopyLastUpdatedAt) {
    return false;
  }

  return expense.__editCopyLastUpdatedAt.getTime() + TIME_TO_DISCARD_EDIT_COPY > now;
}
