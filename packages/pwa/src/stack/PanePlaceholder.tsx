import { Trans } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";

/** What a wide window shows beside the party list while no party is open. */
export function PanePlaceholder() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-neutral-500 dark:text-neutral-400">
      <Icon icon="lucide.arrow-left" width={24} height={24} aria-hidden="true" />
      <p className="max-w-xs text-lg">
        <Trans>Open a party to see it here.</Trans>
      </p>
    </div>
  );
}
