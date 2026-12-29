import { t } from "@lingui/core/macro";
import { partyParent } from "#src/lib/routeParents.ts";
import { createFileRoute } from "@trizum/router";
import { useRef } from "react";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { PartyStatsView } from "#src/components/PartyStatsView.tsx";
import { documentCache } from "#src/lib/automerge/suspense-hooks.js";
import { guardParticipatingInParty } from "#src/lib/guards.js";

export const Route = createFileRoute("/party_/$partyId/stats")({
  parent: partyParent,
  component: PartyStatsRoute,
  pendingComponent: PartyPendingComponent,
  loader: async ({ context, params: { partyId }, location }) => {
    const { party } = await guardParticipatingInParty(partyId, context, location);

    await Promise.all(
      party.chunkRefs.map((chunkRef) => documentCache.readAsync(context.repo, chunkRef.chunkId)),
    );

    return;
  },
});

function PartyStatsRoute() {
  const { partyId } = Route.useParams();
  const scrollElementRef = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={scrollElementRef}
      className="flex h-[100dvh] max-h-[100dvh] min-h-0 touch-pan-y flex-col overflow-y-auto overscroll-y-contain"
    >
      <ScreenHeader title={t`Party stats`} />

      <PartyStatsView scrollElementRef={scrollElementRef} />
    </div>
  );
}
