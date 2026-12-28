import { Trans } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";

export function TransferSuccessState() {
  return (
    <div aria-live="polite" className="my-auto flex flex-col items-center gap-3 text-center">
      <Icon icon="lucide.circle-check" className="text-success-600 dark:text-success-400 size-16" />
      <h1 className="text-2xl font-semibold">
        <Trans>Debt transferred</Trans>
      </h1>
      <p className="text-neutral-600 dark:text-neutral-400">
        <Trans>Opening the recorded expense…</Trans>
      </p>
    </div>
  );
}
