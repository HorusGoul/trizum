import { getConflicts } from "@automerge/automerge/slim";
import {
  insertAt,
  type DocHandle,
  type DocumentId,
  type Repo,
} from "@automerge/automerge-repo/slim";
import { clone } from "@opentf/std";
import { diff } from "@opentf/obj-diff";
import { ulid } from "ulidx";
import {
  assertValidExpenseTransferFields,
  calculateExpenseHash,
  findExpenseById,
  getExpenseTotalAmount,
  type Expense,
} from "./expense.ts";
import type { Party, ParticipantId, PartyExpenseChunk } from "./party.ts";

export const editSessionDuration = 5 * 60_000;

export function shouldUseEditCopy(
  expense: Expense,
  now: number,
): expense is Expense & { __editCopy: Omit<Expense, "__editCopy"> } {
  if (!expense.__editCopy || !expense.__editCopyLastUpdatedAt) {
    return false;
  }

  return expense.__editCopyLastUpdatedAt.getTime() + editSessionDuration > now;
}

export type PartyTimelineChunkRef = {
  chunkId: DocumentId;
  createdAt: Date;
};

export interface PartyTimelineChunk {
  id: DocumentId;
  type: "timelineChunk";
  createdAt: Date;
  partyId: Party["id"];
  maxSize: number;
  entries: TimelineEntry[];
}

export type ExpenseSnapshot = Omit<
  Expense,
  "__hash" | "__editCopy" | "__editCopyLastUpdatedAt" | "__editCopyContributors"
>;

export function snapshotExpense(expense: ExpenseSnapshot): ExpenseSnapshot {
  const {
    id,
    name,
    paidAt,
    paidBy,
    shares,
    photos,
    isTransfer,
    transferKind,
    originalAmount,
    exchangeRate,
  } = expense;

  return clone({
    id,
    name,
    paidAt,
    paidBy,
    shares,
    photos,
    ...(isTransfer !== undefined && { isTransfer }),
    ...(transferKind && { transferKind }),
    ...(originalAmount && { originalAmount }),
    ...(exchangeRate !== undefined && { exchangeRate }),
  });
}

export function restoreSnapshot(chunk: DocHandle<PartyExpenseChunk>, snapshot: ExpenseSnapshot) {
  if (findExpenseById(chunk.doc().expenses, snapshot.id)[0]) return false;
  const restored = snapshotExpense(snapshot);
  assertValidExpenseTransferFields(restored);
  chunk.change((doc) =>
    insertAt(doc.expenses, 0, { ...restored, __hash: calculateExpenseHash(restored) }),
  );

  return true;
}

type Change<T> = { before: T; after: T };

type Changes<T> = {
  [K in keyof T]?: Change<Exclude<T[K], undefined> | (undefined extends T[K] ? null : never)>;
};

type Details = Pick<Party, "name" | "symbol" | "description">;

type ExpenseFields = Pick<
  Expense,
  "name" | "paidAt" | "paidBy" | "shares" | "originalAmount" | "exchangeRate"
>;

export type ExpenseChanges = Changes<ExpenseFields> & {
  photosAdded?: Expense["photos"];
  photosRemoved?: Expense["photos"];
};

type Summary = {
  expenseId: string;
  name: string;
  totalAmount: number;
  originalAmount?: Expense["originalAmount"];
};

type ExpenseEvent =
  | (Summary & {
      type: "expense.created";
      paidBy: Expense["paidBy"];
      participants: string[];
      transferKind?: Expense["transferKind"];
    })
  | {
      type: "expense.updated";
      expenseId: string;
      name: string;
      changes: ExpenseChanges;
      coActorIds?: ParticipantId[];
      payer?: Expense["paidBy"];
      split?: Expense["shares"];
    }
  | { type: "expense.deleted"; expenseId: string; name: string; snapshot: ExpenseSnapshot }
  | (Summary & { type: "expense.restored"; restoredFromEventId?: string });

export type TimelineEvent =
  | ExpenseEvent
  | {
      type:
        | "participant.joined"
        | "participant.added"
        | "participant.archived"
        | "participant.unarchived";
      participantId: string;
      name: string;
    }
  | { type: "participant.renamed"; participantId: string; name: string; previousName: string }
  | { type: "party.updated"; changes: Changes<Details> };

type Metadata = { id: string; at: Date; actorId?: ParticipantId };

export type TimelineEntry = Metadata & TimelineEvent;

export type ExpenseTimelineEntry = Metadata & ExpenseEvent;

export function expenseSummary(expense: ExpenseSnapshot): Summary {
  return {
    expenseId: expense.id,
    name: expense.name,
    totalAmount: getExpenseTotalAmount(expense),
    ...(expense.originalAmount && { originalAmount: clone(expense.originalAmount) }),
  };
}

function change<T>(before: T, after: T): Change<T> | undefined {
  if (diff({ value: before }, { value: after }).length) return clone({ before, after });
}

export function partyChanges(before: Details, after: Details) {
  const changes: Changes<Details> = {};

  if (before.name !== after.name) changes.name = { before: before.name, after: after.name };

  if (before.symbol !== after.symbol)
    changes.symbol = { before: before.symbol ?? null, after: after.symbol ?? null };

  if (before.description !== after.description)
    changes.description = { before: before.description, after: after.description };

  return changes;
}

function photoChanges(before: Expense["photos"], after: Expense["photos"]) {
  const photosAdded = after.filter((id) => !before.includes(id));
  const photosRemoved = before.filter((id) => !after.includes(id));

  return {
    ...(photosAdded.length && { photosAdded }),
    ...(photosRemoved.length && { photosRemoved }),
  };
}

function draftContributors(before: Expense, actorId?: string) {
  // Concurrent first edits may have initialized independent maps on a legacy expense.
  const contributors = new Set(Object.keys(before.__editCopyContributors ?? {}));

  for (const map of Object.values(getConflicts(before, "__editCopyContributors") ?? {})) {
    if (map) for (const id of Object.keys(map)) contributors.add(id);
  }

  return [...contributors].filter((id) => id !== actorId);
}

export function expenseUpdate(
  before: Expense,
  after: Expense,
  actorId?: string,
  includeDraftContributors = false,
): ExpenseEvent | undefined {
  const changes: ExpenseChanges = photoChanges(before.photos, after.photos);
  const name = change(before.name, after.name);
  const paidAt = change(before.paidAt, after.paidAt);
  const paidBy = change(before.paidBy, after.paidBy);
  const shares = change(before.shares, after.shares);
  const originalAmount = change(before.originalAmount ?? null, after.originalAmount ?? null);
  const exchangeRate = change(before.exchangeRate ?? null, after.exchangeRate ?? null);

  if (name) changes.name = name;

  if (paidAt) changes.paidAt = paidAt;

  if (paidBy) changes.paidBy = paidBy;

  if (shares) changes.shares = shares;

  if (originalAmount) changes.originalAmount = originalAmount;

  if (exchangeRate) changes.exchangeRate = exchangeRate;

  if (!Object.keys(changes).length) return;
  const coActorIds = includeDraftContributors ? draftContributors(before, actorId) : [];

  return {
    type: "expense.updated",
    expenseId: after.id,
    name: after.name,
    changes,
    ...(coActorIds.length && { coActorIds }),
    // Keep the unchanged half only when needed to compute historical balance impact.
    ...(paidBy && !shares && { split: clone(before.shares) }),
    ...(shares && !paidBy && { payer: clone(before.paidBy) }),
  };
}

// Independent first writes on older parties can create conflicting lists. Read all branches.
export function timelineRefs(party: Party) {
  if (!party.timelineChunkRefs) return [];
  const conflicts = getConflicts(party, "timelineChunkRefs");

  if (!conflicts) return party.timelineChunkRefs;
  const refs = new Map(party.timelineChunkRefs.map((ref) => [ref.chunkId, ref]));

  for (const list of Object.values(conflicts)) {
    if (!Array.isArray(list)) continue;

    // SAFETY: Each conflicting assignment to timelineChunkRefs is a list of chunk references.
    for (const ref of list as PartyTimelineChunkRef[]) refs.set(ref.chunkId, ref);
  }

  return [...refs.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export function expenseCreated(expense: Expense): TimelineEvent {
  return {
    type: "expense.created",
    ...expenseSummary(expense),
    paidBy: clone(expense.paidBy),
    participants: Object.keys(expense.shares),
    ...(expense.transferKind && { transferKind: expense.transferKind }),
  };
}

export function expenseDeleted(expense: Expense): TimelineEvent {
  return {
    type: "expense.deleted",
    expenseId: expense.id,
    name: expense.name,
    snapshot: snapshotExpense(expense),
  };
}

export function timelineEntry(event: TimelineEvent, actorId?: ParticipantId): TimelineEntry {
  return {
    ...event,
    id: ulid(),
    at: new Date(),
    ...(actorId && { actorId }),
  };
}

export function timelineChunk(
  id: DocumentId,
  partyId: DocumentId,
  entries: TimelineEntry[],
): PartyTimelineChunk {
  return { id, type: "timelineChunk", createdAt: new Date(), partyId, maxSize: 500, entries };
}

// A rejected delete must retract only its own snapshot, even after concurrent appends.
export function retractTimelineEntry(doc: PartyTimelineChunk, id: string) {
  const index = doc.entries.findIndex((entry) => entry.id === id);

  if (index >= 0) doc.entries.splice(index, 1);
}

export async function appendTimeline(
  repo: Repo,
  handle: DocHandle<Party>,
  event: TimelineEvent,
  actorId?: ParticipantId,
) {
  const entry = timelineEntry(event, actorId);
  const current = timelineRefs(handle.doc())[0];

  if (current) {
    // Offline clients may have the reference before they have the chunk.
    const chunk = await repo
      .find<PartyTimelineChunk>(current.chunkId, { signal: AbortSignal.timeout(2000) })
      .catch(() => undefined);

    if (
      chunk &&
      chunk.doc().type === "timelineChunk" &&
      chunk.doc().partyId === handle.documentId &&
      chunk.doc().entries.length < chunk.doc().maxSize
    ) {
      chunk.change((doc) => insertAt(doc.entries, 0, entry));

      return { chunk, entry };
    }
  }

  const next = repo.create<PartyTimelineChunk>(
    timelineChunk(handle.documentId, handle.documentId, [entry]),
  );

  next.change((doc) => {
    doc.id = next.documentId;
  });
  const { createdAt } = next.doc();
  handle.change((doc) => {
    doc.timelineChunkRefs ??= [];
    insertAt(doc.timelineChunkRefs, 0, { chunkId: next.documentId, createdAt });
  });

  return { chunk: next, entry };
}

export type TimelineRow = TimelineEntry & { count: number };

function compose<T>(older?: Change<T>, newer?: Change<T>) {
  if (!older) return newer;

  if (!newer) return older;

  return change(older.before, newer.after);
}

function combine(older: ExpenseChanges, newer: ExpenseChanges): ExpenseChanges {
  const removed = [...(older.photosRemoved ?? []), ...(newer.photosRemoved ?? [])];
  const added = [...(older.photosAdded ?? []), ...(newer.photosAdded ?? [])];

  const fields = {
    name: compose(older.name, newer.name),
    paidAt: compose(older.paidAt, newer.paidAt),
    paidBy: compose(older.paidBy, newer.paidBy),
    shares: compose(older.shares, newer.shares),
    originalAmount: compose(older.originalAmount, newer.originalAmount),
    exchangeRate: compose(older.exchangeRate, newer.exchangeRate),
  };

  return {
    ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value)),
    ...photoChanges(removed, added),
  };
}

function actorSet(entry: Extract<TimelineEntry, { type: "expense.updated" }>) {
  return [entry.actorId, ...(entry.coActorIds ?? [])]
    .sort((a, b) => (a ?? "").localeCompare(b ?? ""))
    .join(",");
}

export function coalesceTimeline(entries: TimelineEntry[]) {
  const rows: TimelineRow[] = [];

  for (const entry of entries) {
    const latest = rows.at(-1);

    if (
      latest?.type === "expense.updated" &&
      entry.type === "expense.updated" &&
      entry.expenseId === latest.expenseId &&
      latest.at.getTime() - entry.at.getTime() <= editSessionDuration &&
      actorSet(entry) === actorSet(latest)
    ) {
      latest.count++;
      const combined = combine(entry.changes, latest.changes);

      // A reverted field can supply the unchanged half of a remaining financial edit.
      if (combined.shares && !combined.paidBy)
        latest.payer =
          entry.changes.paidBy?.before ??
          latest.changes.paidBy?.after ??
          entry.payer ??
          latest.payer;
      else delete latest.payer;

      if (combined.paidBy && !combined.shares)
        latest.split =
          entry.changes.shares?.before ??
          latest.changes.shares?.after ??
          entry.split ??
          latest.split;
      else delete latest.split;

      latest.changes = combined;
    } else rows.push({ ...entry, count: 1 });
  }

  return rows;
}
