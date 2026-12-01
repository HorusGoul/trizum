// PROTOTYPE — throwaway. See ./README.md.
//
// App-level pieces that the single-router app mounts in the root route. With
// one router per screen they would mount once per screen, so the stack mounts
// them once here and the root route skips them.

import { useRouterState, type RegisteredRouter } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { AdvertisingController } from "#src/components/AdvertisingController.tsx";
import { AppRecoveryDialog } from "#src/components/AppRecoveryDialog.tsx";
import { isProtectedAdRoute } from "#src/lib/advertising/advertisingPolicy.ts";
import { trackPage } from "#src/lib/analytics.ts";
import { AppShellHoistedContext } from "./appShellHoistedContext.ts";
import type { StackCoordinator } from "./stackCoordinator.ts";

export function StackAppShell({
  coordinator,
  children,
}: {
  coordinator: StackCoordinator<RegisteredRouter>;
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
    <AppShellHoistedContext value>
      <AdvertisingController protectedFlow={protectedFlow}>
        {children}
        <AppRecoveryDialog />
      </AdvertisingController>
    </AppShellHoistedContext>
  );
}
