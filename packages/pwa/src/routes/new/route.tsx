import { showPartyEntryToast } from "#src/lib/partyEntryToast.ts";
import { useLingui } from "@lingui/react/macro";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { optionalSearchTextSchema } from "#src/lib/routerSearch.ts";
import { useRef } from "react";
import { createFileRoute, useNavigate } from "@trizum/router";
import {
  PartyCreationComposer,
  type CreatedPartyResult,
} from "#src/components/PartyCreationComposer.tsx";
import { parentAt } from "#src/lib/routeParents.ts";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";

interface NewPartySearch {
  preset?: string;
}

export const Route = createFileRoute("/new")({
  parent: parentAt("/"),
  component: New,
  validateSearch: (search: AppSearch): NewPartySearch => ({
    preset: optionalSearchTextSchema.parse(search.preset),
  }),
});

function New() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { preset } = Route.useSearch();
  // A retry after a failed navigation only navigates again, so announce the party once.
  const hasAnnouncedRef = useRef(false);

  async function onCreated({ partyId }: CreatedPartyResult) {
    if (!hasAnnouncedRef.current) {
      hasAnnouncedRef.current = true;
      showPartyEntryToast(t`Party created`);
    }

    await navigate({
      to: "/party/$partyId",
      params: { partyId },
      search: { tab: "expenses" },
      replace: true,
    });
  }

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Create a Party`} />

      <div className="container flex flex-1 flex-col px-4">
        <PartyCreationComposer presetId={preset} onCreated={onCreated} />
      </div>
    </div>
  );
}
