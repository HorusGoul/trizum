import { Suspense, useEffect } from "react";
import { createFileRoute, useNavigate } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { LATEST_WRAPPED_EDITION, getWrappedEdition } from "#src/components/wrapped/editions.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { useFeatureFlag, useIsFeatureFlagsPending } from "#src/hooks/useFeatureFlag.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { partyParent } from "#src/lib/routeParents.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";

interface PartyWrappedSearchParams {
  /** Opens the story on this 0-based slide index; clamped by the target edition. */
  slide?: number;
  /** Starts paused, for reviewing or capturing a single slide. */
  paused?: boolean;
}

export const Route = createFileRoute("/party_/$partyId/wrapped/$year")({
  parent: partyParent,
  component: PartyWrappedRoute,
  pendingComponent: PartyPendingComponent,
  validateSearch: (search: AppSearch): PartyWrappedSearchParams => {
    const params: PartyWrappedSearchParams = {};
    const slide = Number(search.slide);

    if (search.slide !== undefined && search.slide !== null && Number.isFinite(slide)) {
      params.slide = Math.max(Math.trunc(slide), 0);
    }

    if (search.paused === true || search.paused === "true" || search.paused === 1) {
      params.paused = true;
    }

    return params;
  },
  loader: async ({ context, params: { partyId, year }, location }) => {
    const { party } = await guardParticipatingInParty(partyId, context, location);

    if (!getWrappedEdition(year)) return;

    await Promise.all(
      party.chunkRefs.map((chunkRef) => documentCache.readAsync(context.repo, chunkRef.chunkId)),
    );

    return;
  },
});

function PartyWrappedRoute() {
  const { partyId, year } = Route.useParams();
  const { slide, paused } = Route.useSearch();
  const navigate = useNavigate();
  const edition = getWrappedEdition(year);
  const flagEnabled = useFeatureFlag(edition ? edition.flag : LATEST_WRAPPED_EDITION.flag);
  const { isPending: sessionLoading } = useAppSession();
  const flagsPending = useIsFeatureFlagsPending();
  const shouldWaitForFlags = Boolean(edition && !flagEnabled && (sessionLoading || flagsPending));
  const enabled = Boolean(edition && flagEnabled);

  useEffect(() => {
    if (enabled || shouldWaitForFlags) return;

    void navigate({
      to: "/party/$partyId",
      params: { partyId },
      search: { tab: "expenses" },
      replace: true,
    });
  }, [enabled, navigate, partyId, shouldWaitForFlags]);

  if (shouldWaitForFlags) return <PartyPendingComponent />;

  if (!edition || !flagEnabled) return null;

  const EditionView = edition.Component;

  // A new edition or deep link on the open screen restarts the story where it points.
  return (
    <Suspense fallback={<PartyPendingComponent />}>
      <EditionView
        key={`${edition.year}:${slide ?? 0}:${paused ?? false}`}
        initialSlide={slide ?? 0}
        startPaused={paused ?? false}
      />
    </Suspense>
  );
}
