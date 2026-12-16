import { Trans } from "@lingui/react/macro";
import { Suspense, type ReactNode } from "react";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useMultipleSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import type { PartyExpenseChunkBalances, PartyParticipant } from "#src/models/party.ts";

interface ArchiveBalanceNoticeProps {
  participant: Pick<PartyParticipant, "id" | "name">;
}

export function ArchiveBalanceNotice({ participant }: ArchiveBalanceNoticeProps) {
  return (
    <Suspense fallback={<ArchiveExplanation />}>
      <ParticipantBalance participant={participant} />
    </Suspense>
  );
}

function ParticipantBalance({ participant }: ArchiveBalanceNoticeProps) {
  const { party } = useCurrentParty();

  const chunks = useMultipleSuspenseDocument<PartyExpenseChunkBalances>(
    party.chunkRefs.map((ref) => ref.balancesId),
  );

  // Older chunks can predate this participant, but a missing document makes the total unknown.
  let balance = 0;

  for (const { doc } of chunks) {
    if (!doc?.balances) return <ArchiveExplanation />;
    const entry = doc.balances[participant.id];

    if (!entry) continue;

    if (!Number.isSafeInteger(entry.stats?.balance)) return <ArchiveExplanation />;
    balance += entry.stats.balance;
  }

  if (balance === 0) return null;

  const name = participant.name;
  const amount = formatCurrencyAmount(Math.abs(balance), party.currency, "$0.00");

  return (
    <ArchiveExplanation>
      {balance < 0 ? (
        <Trans>
          {name} still owes {amount}.
        </Trans>
      ) : (
        <Trans>
          {name} is still owed {amount}.
        </Trans>
      )}
    </ArchiveExplanation>
  );
}

function ArchiveExplanation({ children }: { children?: ReactNode }) {
  return (
    <output className="block text-sm wrap-anywhere text-neutral-600 dark:text-neutral-400">
      {children && (
        <strong className="block font-medium text-neutral-950 dark:text-neutral-50">
          {children}
        </strong>
      )}
      <Trans>
        Archiving keeps past expenses and debts. Choose Restore to undo archiving. The payer or
        recipient can settle up in Balances.
      </Trans>
    </output>
  );
}
