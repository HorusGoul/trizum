import {
  createAnalytics,
  hasPrivacySignal,
  isAutomatedBrowser,
  type Analytics,
  type AnalyticsAppContext,
  type AnalyticsEvent,
  type AnalyticsEventWithAppContext,
} from "@trizum/analytics";
import { Capacitor } from "@capacitor/core";
import type { DocHandle, DocumentId } from "@automerge/automerge-repo/slim";
import {
  ensureTelemetryId,
  subscribeToPartyListId,
  type PartyList,
} from "#src/models/partyList.ts";
import { getTelemetryId, setTelemetryIdentity } from "./telemetry.ts";
import { NATIVE_APP_ORIGIN } from "./aiInvite.ts";
import { ANALYTICS_PROXY_PATH, ANALYTICS_SITE_ID } from "./api/analyticsConfig.ts";

let client: Analytics | undefined;
let activation: { destination: DocumentId; expiresAt: number } | undefined;

export function initializeAnalytics(routes: readonly string[]) {
  const isProductionHost = window.location.origin === NATIVE_APP_ORIGIN;

  const isEnabledBuild =
    import.meta.env.VITE_APP_ENABLE_ANALYTICS === "true" ||
    (import.meta.env.MODE === "production" && (isProductionHost || Capacitor.isNativePlatform()));

  if (!isEnabledBuild || import.meta.env.VITE_APP_DISABLE_ANALYTICS === "true") return;

  try {
    client = createAnalytics({
      endpoint:
        import.meta.env.VITE_APP_ANALYTICS_URL ||
        new URL(
          ANALYTICS_PROXY_PATH,
          Capacitor.isNativePlatform() ? "https://trizum.app" : window.location.origin,
        ).href,
      siteId: ANALYTICS_SITE_ID,
      hostname: "trizum.app",
      routes,
      canCollect: () =>
        !hasPrivacySignal(navigator) && !isAutomatedBrowser(navigator) && navigator.onLine,
    });
    captureAnalyticsCampaign(window.location.search);
  } catch {
    // A bad optional endpoint must not prevent the app from starting.
  }
}

export function setAnalyticsEnabled(enabled: boolean) {
  if (!enabled) {
    activation = undefined;
    setTelemetryIdentity();
  }

  client?.setEnabled(enabled, getTelemetryId());
}

/** Switching clears the old visit; count success only once the destination is ready. */
export function trackCloudSyncActivated(destination: DocumentId) {
  activation = { destination, expiresAt: Date.now() + 10_000 };
}

/** One subscription owns the current profile, including changes received through sync. */
export function bindAnalytics(handle: DocHandle<PartyList>, getPathname: () => string) {
  let active = true;
  let updating = false;

  function update() {
    if (!active || updating) return;

    if (
      handle.doc().usageAnalyticsEnabled === false ||
      hasPrivacySignal(navigator) ||
      isAutomatedBrowser(navigator)
    ) {
      setAnalyticsEnabled(false);

      return;
    }

    updating = true;

    try {
      ensureTelemetryId(handle);
      setTelemetryIdentity(() => {
        const doc = handle.doc();

        return active && doc.usageAnalyticsEnabled !== false ? doc.telemetryId : undefined;
      });
      client?.setEnabled(navigator.onLine, getTelemetryId());
      trackPage(getPathname());

      if (activation) {
        const pending = activation;
        activation = undefined;

        if (pending.destination === handle.documentId && Date.now() < pending.expiresAt) {
          trackEvent("cloud_sync_activated");
        }
      }
    } finally {
      updating = false;
    }
  }

  const unsubscribe = subscribeToPartyListId((id) => {
    if (id !== handle.documentId) {
      active = false;
      activation = undefined;
      setAnalyticsEnabled(false);
    }
  });

  function visibilityChanged() {
    if (active) client?.visibility(document.hidden);
  }

  function pageHidden() {
    if (active) client?.pagehide();
  }

  function pageShown(event: PageTransitionEvent) {
    if (event.persisted) update();
  }

  handle.on("change", update);
  window.addEventListener("visibilitychange", visibilityChanged);
  window.addEventListener("pagehide", pageHidden);
  window.addEventListener("pageshow", pageShown);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  window.addEventListener("focus", update);
  update();

  return () => {
    active = false;
    unsubscribe();
    handle.off("change", update);
    window.removeEventListener("visibilitychange", visibilityChanged);
    window.removeEventListener("pagehide", pageHidden);
    window.removeEventListener("pageshow", pageShown);
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
    window.removeEventListener("focus", update);
    client?.setEnabled(false);
    setTelemetryIdentity();
  };
}

export function trackPage(pathname: string) {
  captureAnalyticsCampaign(window.location.search);
  client?.page(pathname);

  if (window.document?.hidden) client?.visibility(true);
}

export function captureAnalyticsCampaign(search: string) {
  client?.captureCampaign(search);
}

export function trackEvent(event: Exclude<AnalyticsEvent, AnalyticsEventWithAppContext>) {
  client?.track(event);
}

/** For the few events that also send which app version and platform they came from. */
export function trackEventWithAppContext(
  event: AnalyticsEventWithAppContext,
  context: AnalyticsAppContext,
) {
  client?.track(event, context);
}
