import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { PartyWrappedView } from "#src/components/wrapped/PartyWrappedView.tsx";
import { useFeatureFlag } from "#src/hooks/useFeatureFlag.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { partyParent } from "#src/lib/routeParents.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { WRAPPED_SLIDE_COUNT } from "#src/lib/wrappedShare.ts";

interface PartyWrappedSearchParams {
  /** Opens the story on this slide, 0 through `WRAPPED_SLIDE_COUNT - 1`. */
  slide?: number;
  /** Starts paused, for reviewing or capturing a single slide. */
  paused?: boolean;
}

export const Route = createFileRoute("/party_/$partyId/wrapped")({
  parent: partyParent,
  component: PartyWrappedRoute,
  pendingComponent: PartyPendingComponent,
  validateSearch: (search: AppSearch): PartyWrappedSearchParams => {
    const params: PartyWrappedSearchParams = {};
    const slide = Number(search.slide);

    if (search.slide !== undefined && search.slide !== null && Number.isFinite(slide)) {
      params.slide = Math.min(Math.max(Math.trunc(slide), 0), WRAPPED_SLIDE_COUNT - 1);
    }

    if (search.paused === true || search.paused === "true" || search.paused === 1) {
      params.paused = true;
    }

    return params;
  },
  loader: async ({ context, params: { partyId }, location }) => {
    const { party } = await guardParticipatingInParty(partyId, context, location);

    await Promise.all(
      party.chunkRefs.map((chunkRef) => documentCache.readAsync(context.repo, chunkRef.chunkId)),
    );

    return;
  },
});

function PartyWrappedRoute() {
  const { partyId } = Route.useParams();
  const { slide, paused } = Route.useSearch();
  const navigate = useNavigate();
  const wrappedEnabled = useFeatureFlag("wrapped2026");

  useEffect(() => {
    if (wrappedEnabled) return;

    void navigate({
      to: "/party/$partyId",
      params: { partyId },
      search: { tab: "expenses" },
      replace: true,
    });
  }, [navigate, partyId, wrappedEnabled]);

  if (!wrappedEnabled) return null;

  // A new deep link on the open screen restarts the story where it points.
  return (
    <PartyWrappedView
      key={`${slide ?? 0}:${paused ?? false}`}
      initialSlide={slide ?? 0}
      startPaused={paused ?? false}
    />
  );
}
