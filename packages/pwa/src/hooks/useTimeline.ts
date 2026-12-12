import { useMultipleSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { coalesceTimeline, timelineRefs, type PartyTimelineChunk } from "#src/models/timeline.ts";
import type { Party } from "#src/models/party.ts";
import { useState, startTransition } from "react";

export function useTimeline(party: Party, expenseId?: string) {
  const [pages, setPages] = useState(1);
  const refs = timelineRefs(party);
  const visible = expenseId ? refs : refs.slice(0, pages);
  const chunks = useMultipleSuspenseDocument<PartyTimelineChunk>(visible.map((ref) => ref.chunkId));

  const entries = chunks
    .flatMap(({ doc }) =>
      doc?.type === "timelineChunk" && doc.partyId === party.id ? doc.entries : [],
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime());

  // Collapse before filtering so a different action always breaks a run of saves.
  const rows = coalesceTimeline(entries).filter(
    (row) => !expenseId || ("expenseId" in row && row.expenseId === expenseId),
  );

  return {
    rows,
    hasMore: visible.length < refs.length,
    loadMore: () => startTransition(() => setPages((n) => n + 1)),
  };
}
