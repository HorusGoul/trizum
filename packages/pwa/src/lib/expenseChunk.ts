import type { Repo } from "@automerge/automerge-repo/slim";
import { decodeExpenseId, findExpenseById } from "#src/models/expense.ts";
import type { Party, PartyExpenseChunk } from "#src/models/party.ts";

// Restores retain their original ID even if its encoded chunk has disappeared.
// Only that exceptional case needs to search other chunks, including after rollover.
export async function resolveExpenseChunkId(repo: Repo, party: Party, expenseId: string) {
  const { chunkId } = decodeExpenseId(expenseId);

  if (party.chunkRefs.some((ref) => ref.chunkId === chunkId)) return chunkId;

  for (const ref of party.chunkRefs) {
    const handle = await repo.find<PartyExpenseChunk>(ref.chunkId);

    if (findExpenseById(handle.doc().expenses, expenseId)[0]) return ref.chunkId;
  }

  const latest = party.chunkRefs[0];

  if (!latest) throw new Error("No expense chunk available");

  return latest.chunkId;
}
