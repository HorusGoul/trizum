import { partyParent } from "#src/lib/routeParents.ts";
import { Outlet, createFileRoute } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { guardParticipatingInParty } from "#src/lib/guards.js";

export const Route = createFileRoute("/party_/$partyId/settings")({
  parent: partyParent,
  component: Outlet,
  pendingComponent: PartyPendingComponent,
  loader: async ({ context, params, location }) => {
    await guardParticipatingInParty(params.partyId, context, location);
  },
});
