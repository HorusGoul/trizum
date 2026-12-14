import { ViewingAsProvider } from "#src/components/ViewingAsProvider.tsx";
// The pieces every screen shares. Each screen has its own router, so anything in the root
// route would mount once per screen: these mount once here, above the stack.

import { useRouterState, type RegisteredRouter } from "@trizum/router";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { AdvertisingController } from "#src/components/AdvertisingController.tsx";
import { AppRecoveryDialog } from "#src/components/AppRecoveryDialog.tsx";
import { isProtectedAdRoute } from "#src/lib/advertising/advertisingPolicy.ts";
import { trackPage } from "#src/lib/analytics.ts";
import type { Stack } from "@trizum/router/stack";

export function StackAppShell({
  coordinator,
  children,
}: {
  coordinator: Stack<RegisteredRouter>;
  children: ReactNode;
}) {
  const top = useSyncExternalStore(coordinator.subscribe, () => coordinator.getSnapshot().top);
  const location = useRouterState({ router: top.router, select: (state) => state.location });
  const protectedFlow = isProtectedAdRoute(location.pathname, location.search);

  // A pop to a kept-alive screen resolves nothing in its router, so page views
  // follow the top entry instead of router events.
  useEffect(() => {
    trackPage(location.pathname);
  }, [top.id, location.pathname]);

  return (
    <AdvertisingController protectedFlow={protectedFlow}>
      <ViewingAsProvider>{children}</ViewingAsProvider>
      <AppRecoveryDialog />
    </AdvertisingController>
  );
}
