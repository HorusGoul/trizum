import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import type { Expense } from "#src/models/expense.js";
import { Icon } from "@trizum/ui/Icon";

export function PaidAt({ paidAt }: Pick<Expense, "paidAt">) {
  const { i18n } = useLingui();

  return (
    <dl className="flex items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-400">
      <dt>
        <Icon icon="lucide.calendar" className="size-4" aria-label={t`Paid at`} />
      </dt>
      <dd className="font-medium">
        {i18n.date(paidAt, { day: "numeric", month: "long", year: "numeric" })}
      </dd>
    </dl>
  );
}
