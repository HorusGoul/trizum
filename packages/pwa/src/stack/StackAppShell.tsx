// The pieces every screen shares. Each screen has its own router, so anything in the root
// route would mount once per screen: these mount once here, above the stack.

import { Trans } from "@lingui/react/macro";
import { useRouterState, type RegisteredRouter } from "@trizum/router";
import { Icon } from "@trizum/ui/Icon";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { AdvertisingController } from "#src/components/AdvertisingController.tsx";
import { AppRecoveryDialog } from "#src/components/AppRecoveryDialog.tsx";
import { ViewingAsProvider } from "#src/components/ViewingAsProvider.tsx";
import { useOnlineStatus } from "#src/hooks/useOnlineStatus.ts";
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
      <OfflineIndicator />
      <ViewingAsProvider>{children}</ViewingAsProvider>
      <AppRecoveryDialog />
    </AdvertisingController>
  );
}

function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  return (
    <output
      data-offline={!isOnline || undefined}
      data-react-aria-top-layer="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-10"
    >
      {isOnline ? null : (
        <span className="pt-safe px-safe-or-3 flex items-center justify-center gap-2 bg-neutral-900 text-center text-xs leading-(--offline-indicator-height) font-semibold tracking-tight text-white dark:bg-neutral-800 dark:text-neutral-50">
          <Icon icon="lucide.wifi-off" className="size-4 shrink-0" />
          <Trans>Offline. Your changes will sync when you reconnect.</Trans>
        </span>
      )}
    </output>
  );
}
