import { t } from "@lingui/core/macro";
import { createFileRoute } from "@trizum/router";
import { CardLink } from "@trizum/ui/CardLink";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { Chevron, ProfileGroup, ProfileRow } from "#src/components/profile/ProfileLayout.tsx";
import { useParty } from "#src/hooks/useParty.js";
import { DEFAULT_PARTY_SYMBOL } from "#src/models/party.js";
import { PartyBoostCard } from "./-components/PartyBoostCard.js";

export const Route = createFileRoute("/party_/$partyId/settings/")({
  component: PartySettings,
});

function PartySettings() {
  const { partyId } = Route.useParams();
  const { party } = useParty(partyId);

  const activeCount = Object.values(party.participants).filter(
    (person) => !person.isArchived,
  ).length;

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Party Settings`} />
      <main className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-5 pt-1">
        <CardLink
          href={{ to: "/party/$partyId/settings/details", params: { partyId } }}
          className="items-center gap-3 px-4 py-5"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none grid size-14 shrink-0 place-items-center rounded-full bg-neutral-100 text-3xl dark:bg-neutral-800"
          >
            {party.symbol || DEFAULT_PARTY_SYMBOL}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="line-clamp-2 text-xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">
              {party.name}
            </span>
            <span className="text-sm text-neutral-600 dark:text-neutral-400">
              {t`Party details`} · {party.currency}
            </span>
          </span>
          <Chevron />
        </CardLink>

        <ProfileGroup>
          <ProfileRow
            icon="lucide.users"
            title={t`Participants`}
            value={activeCount}
            href={{ to: "/party/$partyId/settings/participants", params: { partyId } }}
          />
          <ProfileRow
            icon="lucide.layout-template"
            title={t`Expense templates`}
            href={{ to: "/party/$partyId/settings/expense-templates", params: { partyId } }}
          />
        </ProfileGroup>

        <PartyBoostCard partyDocumentId={partyId} boost={party.boost} />
      </main>
    </div>
  );
}
