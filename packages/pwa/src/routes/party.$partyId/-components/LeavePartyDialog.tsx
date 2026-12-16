import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { useActionProp } from "@trizum/ui/useActionProp";
import { ModalSheetNavigationContext } from "@trizum/ui/modalSheetNavigation";
import { Suspense, use, useEffect, useEffectEvent, useId } from "react";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import { usePartyBalances } from "#src/hooks/usePartyBalances.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import type { Party } from "#src/models/party.ts";

export function LeavePartyDialog({
  party,
  isOpen,
  onOpenChange,
  onConfirmAction,
}: {
  party: Party;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmAction: () => Promise<void>;
}) {
  const partyName = party.name;
  const descriptionId = useId();
  const [isPending, confirmLeave] = useActionProp({ action: onConfirmAction });

  const navigation = use(ModalSheetNavigationContext);

  const dismissOnBack = useEffectEvent(() => {
    if (isPending) return false;
    onOpenChange(false);

    return true;
  });

  useEffect(() => {
    if (isOpen) return navigation?.register(() => dismissOnBack());
  }, [isOpen, navigation]);

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={!isPending}
      isKeyboardDismissDisabled={isPending}
      className="px-safe-or-4 py-safe-offset-6 fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 backdrop-blur-md"
    >
      <Modal className="max-h-full w-full max-w-[420px] overflow-y-auto rounded-3xl outline-hidden">
        <Dialog
          aria-describedby={descriptionId}
          className="surface-overlay shadow-overlay flex flex-col gap-3 rounded-3xl p-5 outline-hidden sm:p-6"
        >
          <Heading slot="title" className="text-xl font-semibold wrap-anywhere">
            <Trans>Leave {partyName}?</Trans>
          </Heading>
          <div id={descriptionId} className="text-neutral-600 dark:text-neutral-400">
            <Trans>
              This party will disappear from your list. Your expenses and balance will stay in the
              party. To rejoin, use the party link or code.
            </Trans>
            <span aria-live="polite">
              <Suspense fallback={null}>
                <OutstandingBalance party={party} />
              </Suspense>
            </span>
          </div>
          <Button
            color="danger"
            size="lg"
            className="mt-2 font-semibold"
            isPending={isPending}
            onPress={() => confirmLeave?.()}
          >
            <Trans>Leave party</Trans>
          </Button>
          <Button
            // eslint-disable-next-line jsx-a11y/no-autofocus -- Focus the safe action in a destructive dialog.
            autoFocus
            color="neutral"
            size="lg"
            isDisabled={isPending}
            onPress={() => onOpenChange(false)}
          >
            <Trans>Cancel</Trans>
          </Button>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function OutstandingBalance({ party }: { party: Party }) {
  const participant = useCurrentParticipant();
  const balance = usePartyBalances(party.id)[participant.id]?.stats.balance;

  if (!balance) return null;

  const amount = formatCurrencyAmount(Math.abs(balance), party.currency, "$0.00");

  return (
    <span className="mt-3 block font-semibold text-neutral-950 dark:text-neutral-50">
      {balance < 0 ? (
        <Trans>You still owe {amount}.</Trans>
      ) : (
        <Trans>You’re still owed {amount}.</Trans>
      )}
    </span>
  );
}
