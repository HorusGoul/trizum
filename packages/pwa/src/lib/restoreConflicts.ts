import { clone } from "@opentf/std";
import { getChangesMetaSince, getObjectId, view, type Doc } from "@automerge/automerge/slim";
import { calculateExpenseHash, type Expense } from "#src/models/expense.ts";
import { deleteAt, type DocHandle } from "@automerge/automerge-repo/slim";
import type { PartyExpenseChunk } from "#src/models/party.ts";

const watched = new WeakSet<DocHandle<PartyExpenseChunk>>();

// Only inspect history for duplicates. Each list item has a stable operation ID,
// so an offline peer's edits can be compared with its own insertion, even on legacy chunks.
function editedSinceInsertion(doc: Doc<PartyExpenseChunk>, expense: Expense) {
  const id = getObjectId(expense);

  if (!id) return false;
  const [counter, actor] = id.split("@");

  const insertion = getChangesMetaSince(doc, []).find(
    (change) =>
      change.actor === actor &&
      change.startOp <= Number(counter) &&
      change.maxOp >= Number(counter),
  );

  if (!insertion) return false;
  const original = view(doc, [insertion.hash]).expenses.find((item) => getObjectId(item) === id);

  return original && calculateExpenseHash(original) !== calculateExpenseHash(expense);
}

export function watchRestores(
  handle: DocHandle<PartyExpenseChunk>,
  recalculate: (id: PartyExpenseChunk["partyId"]) => void,
) {
  if (watched.has(handle)) return;
  watched.add(handle);

  function reconcile() {
    if (!handle.isReady()) return;
    const chunk = handle.doc();
    const { expenses, partyId } = chunk;
    const seen = new Map<string, number>();
    const duplicates: number[] = [];
    const replacements = new Map<number, Expense>();

    for (const [index, expense] of expenses.entries()) {
      const first = seen.get(expense.id);

      if (first === undefined) {
        seen.set(expense.id, index);
        continue;
      }

      // Always remove the same list elements, even if a peer hasn't seen the edit
      // yet. Promote the first edited copy into the surviving slot in list order.
      duplicates.push(index);

      if (
        !replacements.has(first) &&
        editedSinceInsertion(chunk, expense) &&
        !editedSinceInsertion(chunk, expenses[first])
      )
        replacements.set(first, expense);
    }

    if (!duplicates.length) return;
    handle.change((doc) => {
      for (const [index, expense] of replacements) doc.expenses[index] = clone(expense);

      for (const index of duplicates.reverse()) deleteAt(doc.expenses, index);
    });
    recalculate(partyId);
  }

  handle.on("change", ({ patches }) => {
    if (
      patches.some(
        (patch) =>
          patch.action === "insert" && patch.path[0] === "expenses" && patch.path.length === 2,
      )
    )
      queueMicrotask(reconcile);
  });
  reconcile();
}
