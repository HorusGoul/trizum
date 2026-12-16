import { Trans } from "@lingui/react/macro";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { Icon } from "@trizum/ui/Icon";
import { BackButton } from "#src/components/BackButton.tsx";

export function MissingExpense({ partyId }: { partyId: string }) {
  return (
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 shrink-0 items-center px-2">
        <BackButton />
      </div>
      <div className="pb-safe-offset-6 container my-auto px-4">
        <div className="surface mx-auto flex max-w-sm flex-col gap-5 rounded-3xl p-5">
          <div aria-live="polite">
            <h1 className="text-xl font-medium">
              <Trans>Expense not found</Trans>
            </h1>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>If this expense was deleted, look for it in Timeline to restore it.</Trans>
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <ButtonLink
              color="accent"
              href={{ to: "/party/$partyId", params: { partyId }, search: { tab: "expenses" } }}
              routerOptions={{ replace: true }}
            >
              <Trans>View expenses</Trans>
            </ButtonLink>
            <ButtonLink
              color="neutral"
              className="gap-2"
              href={{ to: "/party/$partyId/timeline", params: { partyId } }}
              routerOptions={{ replace: true }}
            >
              <Icon icon="lucide.history" width={18} height={18} />
              <Trans>Timeline</Trans>
            </ButtonLink>
          </div>
        </div>
      </div>
    </div>
  );
}
