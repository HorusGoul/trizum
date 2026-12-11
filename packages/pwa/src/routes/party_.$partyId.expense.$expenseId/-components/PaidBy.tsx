import { ParticipantBadge } from "#src/components/ParticipantBadge.tsx";
import { t } from "@lingui/core/macro";
import { Fragment } from "react";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import type { Expense } from "#src/models/expense.js";
import { Icon } from "@trizum/ui/Icon";

export function PaidBy({ paidBy }: Pick<Expense, "paidBy">) {
  const { party } = useCurrentParty();
  const hasMultiple = Object.keys(paidBy).length > 1;

  const paidByElements = Object.entries(paidBy).map(([userId, amount]) => {
    const participant = party.participants[userId];

    const nameNode = (
      <div className="inline-flex items-center gap-1">
        {participant.name}

        <ParticipantBadge participantId={userId} />
      </div>
    );

    if (hasMultiple) {
      return (
        <Fragment key={userId}>
          {nameNode}{" "}
          <span>
            (<CurrencyText amount={amount} currency={party.currency} />)
          </span>
        </Fragment>
      );
    }

    return <Fragment key={userId}>{nameNode}</Fragment>;
  });

  return (
    <dl className="flex">
      <dt className="flex items-center gap-2">
        <Icon icon={hasMultiple ? "lucide.users" : "lucide.user"} aria-hidden="true" />

        <span className="font-medium">{t`Paid by`}</span>
      </dt>
      <dd className="font-semibold">
        &nbsp;
        {paidByElements}
      </dd>
    </dl>
  );
}
