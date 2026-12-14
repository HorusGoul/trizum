import {
  timelineEntry,
  timelineChunk,
  timelineRefs,
  type PartyTimelineChunk,
  type TimelineEvent,
} from "../../src/models/timeline";
import type { Party } from "../../src/models/party";
import type { PartyDocuments } from "./expenseService";

// MCP is anonymous. A payer or a participant being edited is not the acting user.
// Await sync receipts for both the events and any newly published reference.
export async function recordTimeline(
  documents: PartyDocuments,
  party: Party,
  events: TimelineEvent[],
) {
  if (!events.length) return;
  const entries = events.map((event) => timelineEntry(event)).reverse();
  const current = timelineRefs(party)[0];

  if (current) {
    const handle = await documents.find<PartyTimelineChunk>(current.chunkId);
    const chunk = handle.doc();

    if (
      chunk.type === "timelineChunk" &&
      chunk.id === current.chunkId &&
      chunk.partyId === party.id &&
      chunk.entries.length + entries.length <= chunk.maxSize
    ) {
      await handle.change((doc) => {
        doc.entries.unshift(...entries);
      });

      return { chunkId: current.chunkId, entries };
    }
  }

  const next = await documents.create<PartyTimelineChunk>((id) =>
    timelineChunk(id, party.id, entries),
  );

  await documents.change<Party>(party.id, (doc) => {
    doc.timelineChunkRefs ??= [];
    doc.timelineChunkRefs.unshift({ chunkId: next.id, createdAt: next.createdAt });
  });

  return { chunkId: next.id, entries };
}
