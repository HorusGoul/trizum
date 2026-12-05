/* oxlint-disable react/only-export-components -- Apps load this package from dist, so Fast Refresh never reloads this module. */
import {
  startTransition as reactStartTransition,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { getLocationChangeInfo, trimPathRight } from "@trizum/router-core";
import { useLayoutEffect } from "./utils";
import { useRouter } from "./use-router";
import type { AnyRouter } from "@trizum/router-core";

export function settleOwner(owner: NonNullable<AnyRouter["_rendered"]>, rendered: boolean) {
  const settle = owner[1];
  owner.length = 0;
  settle?.(rendered);
}

export function Transitioner({ t }: { t?: Dispatch<SetStateAction<AnyRouter | undefined>> }) {
  const router = useRouter();
  const acknowledgement = (router._rendered ??= []);
  const mountedFor = useRef<AnyRouter | undefined>(undefined);

  useLayoutEffect(() => {
    // oxlint-disable-next-line typescript/unbound-method -- Saved to restore later; it is put back on `router`, never called unbound.
    const previousTransition = router.startTransition;

    const transition = (fn: () => void, expected?: any) =>
      new Promise<boolean>((resolve) => {
        settleOwner(acknowledgement, false);
        acknowledgement.push(expected, resolve);
        t?.(router);
        reactStartTransition(fn);
      });

    // oxlint-disable-next-line react/immutability -- The router owns its transition hook; this swaps it while mounted and the cleanup restores it.
    router.startTransition = transition;
    router._attachHistory?.();

    if (mountedFor.current !== router) {
      mountedFor.current = router;

      router.updateLatestLocation?.();
      const location = router.latestLocation;

      if (location) {
        const nextLocation = router.buildLocation({
          to: location.pathname,
          search: true,
          params: true,
          hash: true,
          state: true,
          _includeValidateSearch: true,
        });

        if (
          trimPathRight(location.publicHref ?? location.href) !==
          trimPathRight(nextLocation.publicHref ?? nextLocation.href)
        ) {
          void router.commitLocation({
            ...nextLocation,
            replace: true,
            ignoreBlocker: true,
          } as any);
        } else {
          const resolvedLocation =
            router.stores.resolvedLocation?.get?.() ?? router.state.resolvedLocation;

          if (
            resolvedLocation?.href === location.href &&
            resolvedLocation.state?.__TSR_key === location.state?.__TSR_key
          ) {
            // Prefer the stable state snapshot. `stores.matches.get()` maps a new
            // array on every call, which would break MatchesInner's identity check.
            acknowledgement.push(router.stores.state.get().matches, (rendered: boolean) => {
              if (rendered) {
                router.emit({
                  type: "onRendered",
                  ...getLocationChangeInfo(resolvedLocation, resolvedLocation),
                });
              }
            });
          } else if (!router._tx) {
            // oxlint-disable-next-line no-console -- Surfaces an error the router catches and does not rethrow.
            router.load().catch(console.error);
          }
        }
      }
    }

    return () => {
      const session = router._pending;

      if (session) {
        clearTimeout(session[3 /* revealTimer */]);
        router._pending = undefined;
      }

      settleOwner(acknowledgement, false);

      if (router.startTransition === transition) {
        router.startTransition = previousTransition;
      }

      router._detachHistory?.();
      mountedFor.current = undefined;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `router._rendered ??= []` is created once per router, so this array is stable; listing it is harmless.
  }, [acknowledgement, router, t]);

  return null;
}
