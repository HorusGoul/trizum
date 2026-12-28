import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import { PartySymbolBadge } from "./PartySymbolBadge.js";

function displayName(party: Party, person: PartyParticipant) {
  const option = getDuplicateParticipantNumbers(Object.values(party.participants)).get(person.id);
  const name = person.name;

  return option ? t`${name} (Option ${option})` : name;
}

export function TransferSummary({
  amount,
  party,
  from,
  to,
  reviewing,
}: {
  amount: number;
  party: Party;
  from: PartyParticipant;
  to: PartyParticipant;
  reviewing: boolean;
}) {
  const debtor = displayName(party, from);
  const creditor = displayName(party, to);

  return (
    <div className="text-center">
      <CurrencyText
        amount={amount}
        currency={party.currency}
        className="block text-4xl font-semibold tracking-tight tabular-nums"
      />
      <p className="mt-2 text-lg">
        <Trans>
          <strong>{debtor}</strong> owes <strong>{creditor}</strong>
        </Trans>
      </p>
      {!reviewing && (
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          {party.symbol} {party.name}
        </p>
      )}
    </div>
  );
}

function PartyRow({ party, children }: { party: Party; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 p-4">
      <PartySymbolBadge party={party} className="size-11 shrink-0" />
      <div className="min-w-0">
        <h2 className="font-semibold">{party.name}</h2>
        <p className="mt-1 text-neutral-600 dark:text-neutral-400">{children}</p>
      </div>
    </div>
  );
}

export function TransferReviewCard({
  origin,
  destination,
  debtor,
  creditor,
}: {
  origin: Party;
  destination: Party;
  debtor: PartyParticipant;
  creditor: PartyParticipant;
}) {
  const debtorName = displayName(destination, debtor);
  const creditorName = displayName(destination, creditor);

  return (
    <div>
      <div className="surface divide-y divide-neutral-950/5 rounded-3xl dark:divide-white/10">
        <PartyRow party={origin}>
          <Trans>This debt will be settled.</Trans>
        </PartyRow>
        <PartyRow party={destination}>
          <Trans>
            {debtorName} will owe {creditorName}.
          </Trans>
        </PartyRow>
      </div>
      <p className="mt-3 px-1 text-sm leading-5 text-neutral-600 dark:text-neutral-400">
        <Trans>Each party gets a transfer record. No money moves.</Trans>
      </p>
    </div>
  );
}
