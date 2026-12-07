import { t } from "@lingui/core/macro";
import { createFileRoute, useNavigate } from "@trizum/router";
import { toast } from "sonner";
import {
  PartyCreationComposer,
  type CreatedPartyResult,
} from "#src/components/PartyCreationComposer.tsx";
import { parentAt } from "#src/lib/routeParents.ts";
import { NewPartyHeader } from "./-components/NewPartyHeader.js";

export const Route = createFileRoute("/new")({
  parent: parentAt("/"),
  component: New,
});

function New() {
  const navigate = useNavigate();

  function onCreated({ partyId }: CreatedPartyResult) {
    toast.success(t`Party created`);
    void navigate({
      to: "/party/$partyId",
      params: { partyId },
      search: { tab: "expenses" },
      replace: true,
    });
  }

  return (
    <div className="flex min-h-full flex-col">
      <NewPartyHeader />

      <div className="pb-safe-offset-8 container mt-2 flex flex-col px-4">
        <PartyCreationComposer onCreated={onCreated} />
      </div>
    </div>
  );
}
