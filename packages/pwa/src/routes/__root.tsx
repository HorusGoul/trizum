import type { Repo } from "@automerge/automerge-repo/slim";
import { createRootRouteWithContext, Outlet, useLocation, useRouter } from "@tanstack/react-router";
import { RouterProvider } from "react-aria-components";
import { shouldReplaceNavigation } from "#src/lib/navigationHistory.ts";
import { AdvertisingController } from "#src/components/AdvertisingController.tsx";
import { AppRecoveryDialog } from "#src/components/AppRecoveryDialog.tsx";
import { isProtectedAdRoute } from "#src/lib/advertising/advertisingPolicy.ts";

interface RouterContext {
  repo: Repo;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Root,
});

function Root() {
  const router = useRouter();
  const location = useLocation();
  const protectedFlow = isProtectedAdRoute(location.pathname, location.search);

  return (
    <AdvertisingController protectedFlow={protectedFlow}>
      <RouterProvider
        navigate={(to, options) => {
          // External URLs are not router destinations; let the browser handle them.
          if (!(to instanceof Object)) {
            window.location.assign(to);

            return;
          }

          const navigationOptions = { ...to, ...options };
          const nextLocation = router.buildLocation(navigationOptions);

          void router.navigate({
            ...navigationOptions,
            replace:
              navigationOptions.replace ??
              shouldReplaceNavigation(router.state.location.href, nextLocation.href),
          });
        }}
        useHref={(to) => (to instanceof Object ? router.buildLocation(to).href : to)}
      >
        <Outlet />
      </RouterProvider>
      <AppRecoveryDialog />
    </AdvertisingController>
  );
}
