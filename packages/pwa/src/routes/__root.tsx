import type { Repo } from "@automerge/automerge-repo/slim";
import { createRootRouteWithContext, Outlet, useRouter } from "@trizum/router";
import { RouterProvider } from "react-aria-components";
import { shouldReplaceNavigation } from "#src/lib/navigationHistory.ts";

interface RouterContext {
  repo: Repo;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Root,
});

function Root() {
  const router = useRouter();

  // The pieces every screen shares are mounted once above the stack, in StackAppShell.
  return (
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
  );
}
