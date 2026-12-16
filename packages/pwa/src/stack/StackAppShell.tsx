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

// Include the device inset and every line of text, even after a resize or locale change.
function reserveOfflineInset(status: HTMLOutputElement | null) {
  if (!status?.parentElement) return;

  const root = status.parentElement;

  const updateInset = () =>
    root.style.setProperty("--offline-inset-top", `${status.getBoundingClientRect().height}px`);

  const observer = new ResizeObserver(updateInset);
  updateInset();
  observer.observe(status);

  return () => {
    observer.disconnect();
    root.style.removeProperty("--offline-inset-top");
  };
}

function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  return (
    <output
      ref={isOnline ? undefined : reserveOfflineInset}
      data-offline={!isOnline || undefined}
      data-react-aria-top-layer="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-10"
    >
      {isOnline ? null : (
        <span className="pt-safe-offset-2 px-safe-or-3 block bg-neutral-900 pb-2 text-center text-xs leading-4 font-semibold tracking-tight text-balance text-white dark:bg-neutral-800 dark:text-neutral-50">
          <Icon icon="lucide.wifi-off" className="me-2 inline-block size-4 align-middle" />
          <Trans>Offline. Your changes will sync when you reconnect.</Trans>
        </span>
      )}
    </output>
  );
}
