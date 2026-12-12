import { deleteAt, type DocHandle } from "@automerge/automerge-repo/slim";
import type { PartyExpenseChunk } from "#src/models/party.ts";

const watched = new WeakSet<DocHandle<PartyExpenseChunk>>();

// A presence check prevents local retries. Concurrent offline insertions are distinct
// list elements, so keep the first in Automerge's convergent list order after sync.
export function watchRestores(
  handle: DocHandle<PartyExpenseChunk>,
  recalculate: (id: PartyExpenseChunk["partyId"]) => void,
) {
  if (watched.has(handle)) return;
  watched.add(handle);

  function reconcile() {
    if (!handle.isReady()) return;
    const { expenses, partyId } = handle.doc();
    const seen = new Set<string>();
    const duplicates: number[] = [];

    for (const [index, expense] of expenses.entries()) {
      if (seen.has(expense.id)) duplicates.push(index);
      seen.add(expense.id);
    }

    if (!duplicates.length) return;
    handle.change((doc) => {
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
