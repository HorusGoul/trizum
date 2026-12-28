import { Trans } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";

export function CashItem() {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-3 font-medium">
      <Icon
        icon="lucide.banknote"
        width={20}
        height={20}
        className="text-neutral-600 dark:text-neutral-400"
      />
      <Trans>Cash</Trans>
    </div>
  );
}
