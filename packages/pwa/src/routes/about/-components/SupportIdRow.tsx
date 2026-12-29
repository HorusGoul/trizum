import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { useId } from "react";
import { toast } from "sonner";
import { useFeatureFlagTargetingKey } from "#src/hooks/useFeatureFlagTargetingKey.ts";

/** Copies the key rollouts target this account or device by, for support requests. */
export function SupportIdRow() {
  const { t } = useLingui();
  const supportId = useFeatureFlagTargetingKey();
  const supportIdDescription = useId();

  if (supportId === undefined) return null;

  async function copySupportId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      toast.success(t`Support ID copied`);
    } catch {
      toast.error(t`Could not copy the support ID.`);
    }
  }

  return (
    <RowButton
      aria-label={t`Copy support ID`}
      aria-describedby={supportIdDescription}
      className="flex min-h-14 items-center gap-3 px-4 py-3 text-neutral-950 dark:text-neutral-50"
      onPress={() => void copySupportId(supportId)}
    >
      <Icon icon="lucide.fingerprint" width={20} height={20} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium">
          <Trans>Support ID</Trans>
        </span>
        <span
          id={supportIdDescription}
          className="font-mono text-xs [overflow-wrap:anywhere] text-neutral-600 dark:text-neutral-400"
        >
          {supportId}
        </span>
      </span>
      <Icon
        icon="lucide.copy"
        width={16}
        height={16}
        className="shrink-0 text-neutral-400 dark:text-neutral-500"
      />
    </RowButton>
  );
}
