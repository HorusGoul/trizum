import { playSound } from "@trizum/ui/sounds";
import { parentAt } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { createFileRoute } from "@trizum/router";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { toast } from "sonner";
import { BackButton } from "#src/components/BackButton.js";
import { PartyListCard, type PartyListCardAction } from "#src/components/PartyListCard.tsx";
import { usePartyList } from "#src/hooks/usePartyList.js";
import type { PartyList } from "#src/models/partyList.js";
import { documentCache } from "#src/lib/automerge/suspense-hooks.js";
import { getOrderedPartySections } from "#src/lib/partyListOrdering.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";

export const Route = createFileRoute("/archived")({
  parent: parentAt("/"),
  component: ArchivedParties,
});

function ArchivedParties() {
  const { partyList, setPartyArchived } = usePartyList();
  const archivedPartyIds = useArchivedPartyIds(partyList);

  return (
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />

        <h1 className="max-h-12 truncate px-4 text-xl font-medium">
          <Trans>Archived Parties</Trans>
        </h1>
      </div>

      <div className="pb-safe-offset-8 container mt-4 flex flex-1 flex-col gap-4 px-2">
        {archivedPartyIds.length > 0 ? (
          archivedPartyIds.map((partyId) => {
            const actions: PartyListCardAction[] = [
              {
                key: "restore",
                icon: "lucide.archive-restore",
                label: t`Restore to home`,
                onAction: () => {
                  setPartyArchived(partyId, false);
                  trackEvent("party_restored");
                  playSound("toggle");
                  toast.success(t`Party restored to home`);
                },
              },
            ];

            return (
              <PartyListCard
                actions={actions}
                key={partyId}
                partyId={partyId}
                isArchived={true}
                currentParticipantId={partyList.participantInParties[partyId] ?? null}
              />
            );
          })
        ) : (
          <ArchivedEmptyState />
        )}
      </div>
    </div>
  );
}

function useArchivedPartyIds(partyList: PartyList) {
  const repo = useRepo();
  const { archivedPartyIds } = getOrderedPartySections(partyList);

  for (const partyId of archivedPartyIds) {
    documentCache.prefetch(repo, partyId);
  }

  return archivedPartyIds;
}

function ArchivedEmptyState() {
  return (
    <div className="surface rounded-3xl p-6 text-center">
      <div className="mx-auto flex max-w-md flex-col items-center gap-4">
        <div className="rounded-full bg-neutral-100 p-4 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
          <Icon icon="lucide.archive-restore" width={22} height={22} />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>No archived parties</Trans>
          </h2>
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>
              Archive a party from the home screen when you want to clear some space without losing
              it.
            </Trans>
          </p>
        </div>

        <ButtonLink
          href={{ to: "/" }}
          color="neutral"
          className="inline-flex w-auto px-4 text-sm font-semibold"
        >
          <Trans>Back to home</Trans>
        </ButtonLink>
      </div>
    </div>
  );
}
