import { t } from "@lingui/core/macro";
import type { Party } from "#src/models/party.ts";
import type { Expense } from "#src/models/expense.ts";
import type { TimelineRow, TimelineEntry } from "#src/models/timeline.ts";
import { formatCurrencyAmount } from "./formatCurrencyAmount.ts";

export function participantName(party: Party, id?: string) {
  return (id && party.participants[id]?.name) || t`Someone`;
}

export function actorName(party: Party, event: TimelineEntry) {
  const actor = participantName(party, event.actorId);

  if (event.type !== "expense.updated" || !event.coActorIds?.length) return actor;
  const others = event.coActorIds.length;
  const second = participantName(party, event.coActorIds[0]);

  return others === 1 ? t`${actor} & ${second}` : t`${actor} & ${others} others`;
}

export function money(party: Party, amount: number) {
  return formatCurrencyAmount(amount, party.currency, "$0.00");
}

export function original(value: Expense["originalAmount"] | null) {
  return value ? formatCurrencyAmount(value.amount, value.currency, "$0.00") : "—";
}

export function restoredBy(rows: TimelineRow[], party: Party) {
  const restored = new Map<string, string>();

  for (const row of rows)
    if (row.type === "expense.restored" && row.restoredFromEventId)
      restored.set(row.restoredFromEventId, actorName(party, row));

  return restored;
}
