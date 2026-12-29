import { useState } from "react";
import { RadioGroup } from "react-aria-components";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { useNavigate } from "@trizum/router";
import { Button } from "@trizum/ui/Button";
import { RowButton } from "@trizum/ui/RowButton";
import { Icon } from "@trizum/ui/Icon";
import {
  ModalSheet,
  ModalSheetSection,
  ModalSheetHeader,
  ModalSheetTitle,
  ModalSheetDescription,
  ModalSheetContent,
} from "@trizum/ui/ModalSheet";
import { ParticipantRadio } from "#src/components/ParticipantPicker.tsx";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import type { SimplifiedTransaction } from "#src/models/expense.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";

export function TransferDebtAction({ debts }: { debts: SimplifiedTransaction[] }) {
  const { party } = useCurrentParty();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<SimplifiedTransaction>();

  const selected = debts.find(
    (d) => d.toId === choice?.toId && d.fromId === choice.fromId && d.amount === choice.amount,
  );

  function transfer({ fromId, toId, amount }: SimplifiedTransaction) {
    setOpen(false);
    void navigate({
      to: "/party/$partyId/transfer-debt",
      params: { partyId: party.id },
      search: { fromId, toId, amount: Math.abs(amount) },
    });
  }

  function money(d: SimplifiedTransaction) {
    return formatCurrencyAmount(Math.abs(d.amount), party.currency, "$0.00");
  }

  const selectedAmount = selected && money(selected);
  const title = t`Choose a debt`;

  return (
    <>
      <RowButton
        className="flex min-h-12 items-center gap-2 py-3 ps-3 pe-4 text-left text-sm font-medium"
        onPress={() => {
          if (debts.length === 1) {
            transfer(debts[0]);

            return;
          }

          setChoice(undefined);
          setOpen(true);
        }}
      >
        <span className="grid w-9 shrink-0 place-items-center">
          <Icon icon="lucide.corner-down-right" className="size-5 text-neutral-500" />
        </span>
        <span className="flex-1">
          <Trans>Transfer to another party</Trans>
        </span>
        <Icon icon="lucide.chevron-right" className="size-5 text-neutral-500" />
      </RowButton>
      <ModalSheet isOpen={open} onOpenChange={setOpen} aria-label={title}>
        <ModalSheetHeader>
          <ModalSheetSection>
            <ModalSheetTitle className="text-xl">{title}</ModalSheetTitle>
            <ModalSheetDescription className="mt-2">
              <Trans>Which payment do you want to move to another party?</Trans>
            </ModalSheetDescription>
          </ModalSheetSection>
        </ModalSheetHeader>
        <ModalSheetContent>
          <ModalSheetSection className="flex flex-col gap-4 py-2">
            <RadioGroup
              aria-label={title}
              value={selected?.toId ?? null}
              onChange={(id) => setChoice(debts.find((d) => d.toId === id))}
              className="flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl bg-neutral-100 dark:divide-white/10 dark:bg-neutral-800"
            >
              {debts.map((d) => (
                <ParticipantRadio
                  key={d.toId}
                  value={d.toId}
                  name={party.participants[d.toId].name}
                >
                  <span className="font-semibold tabular-nums">{money(d)}</span>
                </ParticipantRadio>
              ))}
            </RadioGroup>
            <Button
              color="accent"
              size="lg"
              isDisabled={!selected}
              onPress={() => {
                if (selected) transfer(selected);
              }}
            >
              {selectedAmount ? t`Continue with ${selectedAmount}` : <Trans>Continue</Trans>}
            </Button>
          </ModalSheetSection>
        </ModalSheetContent>
      </ModalSheet>
    </>
  );
}
