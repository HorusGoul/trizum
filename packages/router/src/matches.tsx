/* oxlint-disable react/only-export-components -- Apps load this package from dist, so Fast Refresh never reloads this module. */
import { Suspense, useState } from "react";
import {
  rootRouteId,
  type AnyRouter,
  type MakeRouteMatchUnion,
  type RegisteredRouter,
} from "@trizum/router-core";
import { isServer } from "@trizum/router-core/is-server";
import { CatchBoundary } from "./catch-boundary";
import { Match, renderPending } from "./match";
import { errorResetContext, matchContext } from "./match-context";
import { SafeFragment } from "./safe-fragment";
import { settleOwner, Transitioner } from "./transitioner";
import { useLayoutEffect } from "./utils";
import { useRouter } from "./use-router";
import { useRouterState } from "./use-router-state";
import { useMatch } from "./use-match";
import type { StructuralSharingOption, ValidateSelected } from "./structural-sharing";

export function Matches() {
  const router = useRouter();
  const rootRoute = router.routesById[rootRouteId];
  const pendingElement = renderPending(router, rootRoute);
  const ResolvedSuspense = (isServer ?? router.isServer) || router.ssr ? SafeFragment : Suspense;
  const [, setRouter] = useState<AnyRouter>();

  const inner = (
    <>
      {!(isServer ?? router.isServer) && <Transitioner t={setRouter} />}
      <ResolvedSuspense fallback={pendingElement}>
        <MatchesInner />
      </ResolvedSuspense>
    </>
  );

  return router.options.InnerWrap ? (
    <router.options.InnerWrap>{inner}</router.options.InnerWrap>
  ) : (
    inner
  );
}

function MatchesInner() {
  const router = useRouter();
  const acknowledgement = (router._rendered ??= []);

  const matches = (
    (isServer ?? router.isServer)
      ? router.stores.matches.get()
      : // eslint-disable-next-line react-hooks/rules-of-hooks
        useRouterState({
          select: (state) => acknowledgement[0 /* offered */] ?? state.matches,
        })
  ) as ReturnType<typeof router.stores.matches.get>;

  const match = matches[0];
  const routeId = match?.routeId;
  let errorReset = "";

  for (let i = 0; i < matches.length; i++) {
    const item = matches[i]!;
    errorReset += `${item.id}:${item.status}:${item.updatedAt}:`;
  }

  useLayoutEffect(() => {
    if (acknowledgement[0 /* offered */] === matches) {
      settleOwner(acknowledgement, true);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `router._rendered ??= []` is created once per router, so this array is stable; listing it is harmless.
  }, [acknowledgement, matches]);

  const matchComponent = routeId ? <Match routeId={routeId} /> : null;

  return (
    <errorResetContext.Provider value={errorReset}>
      <matchContext.Provider value={routeId}>
        {router.options.disableGlobalCatchBoundary ? (
          matchComponent
        ) : (
          <CatchBoundary
            getResetKey={() => errorReset}
            onCatch={
              process.env.NODE_ENV !== "production"
                ? (error) => {
                    // oxlint-disable-next-line no-console -- Warns developers about a likely mistake; the warning is part of the router's behaviour.
                    console.warn(
                      `Warning: The following error wasn't caught by any route! At the very least, consider setting an 'errorComponent' in your RootRoute!`,
                    );
                    // oxlint-disable-next-line no-console -- Warns developers about a likely mistake; the warning is part of the router's behaviour.
                    console.warn(`Warning: ${error.message || error.toString()}`);
                  }
                : undefined
            }
          >
            {matchComponent}
          </CatchBoundary>
        )}
      </matchContext.Provider>
    </errorResetContext.Provider>
  );
}

export interface UseMatchesBaseOptions<TRouter extends AnyRouter, TSelected, TStructuralSharing> {
  select?: (
    matches: Array<MakeRouteMatchUnion<TRouter>>,
  ) => ValidateSelected<TRouter, TSelected, TStructuralSharing>;
}

export type UseMatchesResult<TRouter extends AnyRouter, TSelected> = unknown extends TSelected
  ? Array<MakeRouteMatchUnion<TRouter>>
  : TSelected;

export function useMatches<
  TRouter extends AnyRouter = RegisteredRouter,
  TSelected = unknown,
  TStructuralSharing extends boolean = boolean,
>(
  opts?: UseMatchesBaseOptions<TRouter, TSelected, TStructuralSharing> &
    StructuralSharingOption<TRouter, TSelected, TStructuralSharing>,
): UseMatchesResult<TRouter, TSelected> {
  return useRouterState({
    structuralSharing: opts?.structuralSharing,
    select: (s) => (opts?.select ? opts.select(s.matches as any) : (s.matches as any)),
  }) as UseMatchesResult<TRouter, TSelected>;
}

/** Select the matches around the calling route (parents or children). */
function useRelativeMatches<
  TRouter extends AnyRouter,
  TSelected,
  TStructuralSharing extends boolean,
>(
  opts:
    | (UseMatchesBaseOptions<TRouter, TSelected, TStructuralSharing> &
        StructuralSharingOption<TRouter, TSelected, TStructuralSharing>)
    | undefined,
  pick: (matches: Array<any>, index: number) => Array<any>,
): UseMatchesResult<TRouter, TSelected> {
  const routeId = useMatch({ select: (m: any) => m?.routeId } as any);

  return useRouterState({
    structuralSharing: opts?.structuralSharing,
    select: (s) => {
      const index = s.matches.findIndex((m: any) => m.routeId === routeId);
      const picked = pick(s.matches, index);

      return opts?.select ? opts.select(picked as any) : (picked as any);
    },
  }) as UseMatchesResult<TRouter, TSelected>;
}

export function useParentMatches<
  TRouter extends AnyRouter = RegisteredRouter,
  TSelected = unknown,
  TStructuralSharing extends boolean = boolean,
>(
  opts?: UseMatchesBaseOptions<TRouter, TSelected, TStructuralSharing> &
    StructuralSharingOption<TRouter, TSelected, TStructuralSharing>,
): UseMatchesResult<TRouter, TSelected> {
  return useRelativeMatches<TRouter, TSelected, TStructuralSharing>(opts, (matches, index) =>
    matches.slice(0, Math.max(index, 0)),
  );
}

export function useChildMatches<
  TRouter extends AnyRouter = RegisteredRouter,
  TSelected = unknown,
  TStructuralSharing extends boolean = boolean,
>(
  opts?: UseMatchesBaseOptions<TRouter, TSelected, TStructuralSharing> &
    StructuralSharingOption<TRouter, TSelected, TStructuralSharing>,
): UseMatchesResult<TRouter, TSelected> {
  return useRelativeMatches<TRouter, TSelected, TStructuralSharing>(opts, (matches, index) =>
    matches.slice(index + 1),
  );
}
