import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { TrizumSpinner } from "@trizum/ui/TrizumSpinner";
import { PartyEntry } from "#src/components/PartyEntry.tsx";
import { validateTricountKey } from "./validation.js";

export function ImportEntry({
  link,
  checking,
  unavailable,
  onChange,
  onSubmit,
}: {
  link?: string;
  checking: boolean;
  unavailable: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useLingui();

  return (
    <PartyEntry
      name="key"
      label={t`Tricount URL or key`}
      placeholder="https://tricount.com/…"
      description={t`Paste a link, key or sharing message. You’ll review the party before importing.`}
      value={link ?? ""}
      onChange={onChange}
      error={link === undefined ? undefined : validateTricountKey(link)}
      busy={checking}
      action={checking ? t`Checking link…` : unavailable ? t`Try again` : t`Preview party`}
      onSubmit={onSubmit}
    >
      {checking ? (
        <output className="flex items-center gap-3 rounded-3xl bg-neutral-100 p-4 dark:bg-neutral-800">
          <TrizumSpinner size={32} className="shrink-0 motion-reduce:animate-none!" />
          <Trans>Fetching expenses and participants…</Trans>
        </output>
      ) : unavailable ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-3xl bg-neutral-100 p-4 dark:bg-neutral-800"
        >
          <Icon icon="lucide.unlink" className="text-danger-500 mt-1 shrink-0" />
          <div>
            <p className="font-semibold">
              <Trans>Couldn’t open this link</Trans>
            </p>
            <p className="mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              <Trans>Check your connection and make sure you copied the full sharing link.</Trans>
            </p>
          </div>
        </div>
      ) : (
        <details className="group rounded-2xl bg-neutral-100 dark:bg-neutral-800">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-3xl px-4 py-3 font-medium [&::-webkit-details-marker]:hidden">
            <Icon icon="lucide.circle-help" className="size-5 shrink-0" />
            <span className="flex-1">
              <Trans>Where do I find the link?</Trans>
            </span>
            <Icon
              icon="lucide.chevron-down"
              className="size-5 shrink-0 text-neutral-400 group-open:rotate-180"
            />
          </summary>
          <p className="px-4 pb-4 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            <Trans>
              Open the group in Tricount, tap Share and copy the invitation link. You can also paste
              the whole invitation here.
            </Trans>
          </p>
        </details>
      )}
    </PartyEntry>
  );
}
