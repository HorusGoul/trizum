import { showPartyEntryToast } from "#src/lib/partyEntryToast.ts";
import { useLingui } from "@lingui/react/macro";
import { useRef } from "react";
import { createFileRoute, useNavigate } from "@trizum/router";
import {
  PartyCreationComposer,
  type CreatedPartyResult,
} from "#src/components/PartyCreationComposer.tsx";
import { parentAt } from "#src/lib/routeParents.ts";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";

export const Route = createFileRoute("/new")({
  parent: parentAt("/"),
  component: New,
});

function New() {
  const { t } = useLingui();
  const navigate = useNavigate();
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
      <ScreenHeader title={t`New trizum`} />

      <div className="container flex flex-1 flex-col px-4">
        <PartyCreationComposer onCreated={onCreated} />
      </div>
    </div>
  );
}
