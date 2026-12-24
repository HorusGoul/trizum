import { Suspense, type ReactNode } from "react";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { useMultipleSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import type { Party, PartyExpenseChunkBalances } from "#src/models/party.ts";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import {
  ModalSheet,
  ModalSheetContent,
  ModalSheetDescription,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";

export function ConfirmNamesake({
  name,
  details,
  onConfirm,
  onDismiss,
}: {
  name: string;
  details: ReactNode;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  return (
    <ModalSheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <ModalSheetHeader>
        <ModalSheetSection className="flex flex-col gap-1">
          <ModalSheetTitle className="text-2xl font-bold wrap-anywhere">
            <Trans>Join as {name}?</Trans>
          </ModalSheetTitle>
          {details}
          <ModalSheetDescription>
            <Trans>
              More than one person has this name. Joining adds your profile and payment details to
              this entry. If you're unsure, check with the person who invited you.
            </Trans>
          </ModalSheetDescription>
        </ModalSheetSection>
      </ModalSheetHeader>
      <ModalSheetContent>
        <ModalSheetSection className="flex flex-col gap-3 pt-3">
          <Button color="accent" size="lg" onPress={onConfirm}>
            <Trans>This is me</Trans>
          </Button>
          <Button color="neutral" size="lg" onPress={onDismiss}>
            <Trans>Cancel</Trans>
          </Button>
        </ModalSheetSection>
      </ModalSheetContent>
    </ModalSheet>
  );
}

export function NamesakeDetails({
  party,
  participantId,
  option,
}: {
  party: Party | undefined;
  participantId: string;
  option?: number;
}) {
  if (option === undefined) return null;

  return (
    <span className="block text-sm text-neutral-600 dark:text-neutral-400">
      <Trans>Option {option}</Trans>
      {party && (
        <Suspense fallback={null}>
          <NamesakeBalance party={party} participantId={participantId} />
        </Suspense>
      )}
    </span>
  );
}

function NamesakeBalance({ party, participantId }: { party: Party; participantId: string }) {
  // A missing chunk would show a misleading partial balance. Keep the numbered option usable.
  const chunks = useMultipleSuspenseDocument<PartyExpenseChunkBalances>(
    party.chunkRefs.map((ref) => ref.balancesId),
  );

  let balance = 0;

  for (const { doc } of chunks) {
    if (!doc?.balances) return null;
    const entry = doc.balances[participantId];

    if (!entry) continue;

    if (!Number.isSafeInteger(entry.stats?.balance)) return null;
    balance += entry.stats.balance;
  }

  const amount = formatCurrencyAmount(Math.abs(balance), party.currency, "$0.00");

  return (
    <>
      {" · "}
      {balance < 0 ? (
        <Trans>Owes {amount}</Trans>
      ) : balance > 0 ? (
        <Trans>Is owed {amount}</Trans>
      ) : (
        <Trans>Settled up</Trans>
      )}
    </>
  );
}
