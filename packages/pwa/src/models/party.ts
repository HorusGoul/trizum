import type { PartyTimelineChunkRef } from "./timeline.ts";
import type { PaymentMethods } from "./paymentMethod.ts";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import type { ExpenseUser } from "#src/lib/expenses.js";
import type { BalancesByParticipant, Expense } from "./expense";
import type { CurrencyCode } from "#src/lib/money.ts";
import type { MediaFile } from "./media";
import type { ExpenseTemplate } from "./expenseTemplate";

export interface Party {
  id: DocumentId;
  type: "party";
  name: string;
  symbol?: string;
  description: string;
  currency: CurrencyCode;
  participants: Record<ExpenseUser, PartyParticipant>;
  chunkRefs: PartyExpenseChunkRef[];
  timelineChunkRefs?: PartyTimelineChunkRef[];
  expenseTemplates?: Record<ExpenseTemplate["id"], ExpenseTemplate>;
  defaultExpenseTemplateId?: ExpenseTemplate["id"];
  onlyUseCustomExpenseTemplates?: boolean;
  /** Shared local-feature cache, never authorization for server-side operations. */
  boost?: PartyBoostSnapshot;
}

export type BoostId = string;

export type ParticipantId = PartyParticipant["id"];

export type PartyBoostSnapshot = Record<BoostId, PartyBoost>;

export interface PartyBoost {
  boostId: BoostId;
  participantId: ParticipantId;
  checkedAt: string;
  boostedAt: string;
}

export const DEFAULT_PARTY_SYMBOL = "🏝️";

export type BalancesSortedBy = "name" | "balance-ascending" | "balance-descending";

export interface PartyParticipant {
  id: ExpenseUser;
  name: string;
  /** Original name when an import numbered a namesake, until explicitly renamed. */
  importedAlias?: string;
  phone?: string;
  paymentMethods?: PaymentMethods;
  avatarId?: MediaFile["id"] | null;
  isArchived?: boolean;
  personalMode?: boolean;
  balancesSortedBy?: BalancesSortedBy;
  alwaysUseDefaultExpenseTemplate?: boolean;
}

export function isOnlyActiveParticipant(party: Party, participantId: ParticipantId) {
  const active = Object.values(party.participants).filter((person) => !person.isArchived);

  return active.length === 1 && active[0].id === participantId;
}

export interface PartyExpenseChunkRef {
  chunkId: PartyExpenseChunk["id"];
  createdAt: Date;
  balancesId: PartyExpenseChunkBalances["id"];
}

export interface PartyExpenseChunk {
  id: DocumentId;
  type: "expenseChunk";
  createdAt: Date;
  expenses: Expense[];
  maxSize: number;
  partyId: Party["id"];
}

export interface PartyExpenseChunkBalances {
  id: DocumentId;
  type: "expenseChunkBalances";
  balances: BalancesByParticipant;
  partyId: Party["id"];
}
