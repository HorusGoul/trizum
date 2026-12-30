import { readCollectConfig } from "./insightflare.js";
import { isTelemetryId, redactPathname } from "./privacy.js";
import {
  analyticsEvents,
  analyticsEventsWithAppContext,
  type AnalyticsAppContext,
  type AnalyticsEvent,
  type AnalyticsEventArgs,
} from "./events.js";
import { readAnalyticsCampaign } from "./campaign.js";

export {
  analyticsCampaignSchema,
  MCP_HANDOFF_CAMPAIGN,
  readAnalyticsCampaign,
} from "./campaign.js";

export type { AnalyticsCampaign } from "./campaign.js";

const queueLimit = 20;
const allowedAnalyticsEvents = new Set(Object.keys(analyticsEvents));

const appContextEvents = new Set<string>(analyticsEventsWithAppContext);
const appVersionPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const appPlatforms = new Set(["android", "ios", "web"]);

/** Re-validates the allowlisted properties so callers cannot widen what is sent. */
function readEventData(
  event: AnalyticsEvent,
  context: AnalyticsAppContext | undefined,
): AnalyticsEventData {
  if (!appContextEvents.has(event) || !context) return {};

  const data: AnalyticsEventData = {};

  // Send the exact text that was validated: the regex coerces its input, so
  // assigning the original value could forward a non-string that merely
  // stringifies to a version.
  const appVersion = String(context.appVersion);

  if (appVersionPattern.test(appVersion)) data.appVersion = appVersion;

  if (appPlatforms.has(context.platform)) data.platform = context.platform;

  return data;
}

export { hasPrivacySignal, isAutomatedBrowser, isTelemetryId } from "./privacy.js";

export type {
  AnalyticsAppContext,
  AnalyticsEvent,
  AnalyticsEventArgs,
  AnalyticsEventWithAppContext,
} from "./events.js";

/** Only the allowlisted app context ever reaches the collector. */
export type AnalyticsEventData = Partial<AnalyticsAppContext>;

export { createAnonymousServerAnalytics } from "./server.js";

export type { McpAnalyticsEvent } from "./events.js";

export interface AnalyticsOptions {
  endpoint: string;
  siteId: string;
  hostname: string;
  routes: readonly string[];
  /** Rechecked at collection time, including after asynchronous bootstrap. */
  canCollect: () => boolean;
  fetch?: typeof globalThis.fetch;
}

interface Visit {
  pathname: string;
  query: string;
  visitId: string;
  startedAt: number;
}

interface AnalyticsVisitPayload extends Visit {
  siteId: string;
  hostname: string;
  timestamp: number;
  visitorId: string;
  hash: string;
  title: string;
  referrerUrl: string;
  userId?: string;
  collectToken?: string;
}

export type AnalyticsPayload = AnalyticsVisitPayload &
  (
    | ((
        | { kind: "pageview" }
        | { kind: "leave"; exitReason: "route_change" | "pagehide"; durationMs: number }
        | { kind: "visibility"; visibilityState: "visible" | "hidden" }
      ) & { eventId?: never; eventName?: never; eventData?: never })
    | {
        kind: "custom_event";
        eventId: string;
        eventName: AnalyticsEvent;
        eventData: AnalyticsEventData;
      }
  );

export function createAnalytics(options: AnalyticsOptions) {
  const endpoint = new URL(options.endpoint);

  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) {
    throw new Error("Analytics requires an HTTPS endpoint without credentials");
  }

  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, "")}/`;
  endpoint.search = "";
  endpoint.hash = "";
  const scriptUrl = new URL("script.js", endpoint);
  scriptUrl.searchParams.set("siteId", options.siteId);
  const collectUrl = new URL("collect", endpoint);
  const fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  let state: "pending" | "enabled" | "disabled" = "pending";
  let telemetryId: string | undefined;
  let startup: AnalyticsPayload[] = [];
  const startupDeadline = Date.now() + 10_000;
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  let controller = new AbortController();
  let visit: Visit | undefined;
  let lastPathname: string | undefined;
  let campaignQuery = "";
  let hiddenAt: number | undefined;
  let token: { value?: string; expiresAt: number } | undefined;
  let queue = { pending: 0, tail: Promise.resolve() };

  function allowed() {
    return state === "enabled" && options.canCollect();
  }

  function discardStartup() {
    startup = [];
    clearTimeout(startupTimer);
    startupTimer = undefined;
  }

  function disable() {
    state = "disabled";
    telemetryId = undefined;
    discardStartup();
    controller.abort();
    controller = new AbortController();
    queue = { pending: 0, tail: Promise.resolve() };
    token = undefined;
    clearVisit();
    campaignQuery = "";
  }

  function canRecord() {
    if (!options.canCollect()) {
      disable();

      return false;
    }

    return state === "enabled" || (state === "pending" && Date.now() < startupDeadline);
  }

  async function send(payload: AnalyticsPayload, signal: AbortSignal) {
    if (signal.aborted || !allowed()) return;
    const request = new AbortController();
    const abortRequest = () => request.abort();
    signal.addEventListener("abort", abortRequest, { once: true });
    // Compose cancellation without AbortSignal.any/timeout (older iOS WebViews).
    const timeout = setTimeout(abortRequest, 5000);

    try {
      // Bound individual requests so an unavailable collector cannot hold the queue.
      const requestSignal = request.signal;

      if (!token || token.expiresAt <= Date.now()) {
        const response = await fetch(scriptUrl, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          signal: requestSignal,
        });

        if (!response.ok || signal.aborted || !allowed()) return;
        const config = readCollectConfig(await response.text(), options.siteId);

        if (!config || signal.aborted || !allowed()) return;
        token = {
          value: config.collectToken,
          expiresAt: config.collectToken ? Date.now() + 5 * 60_000 : Infinity,
        };
      }

      if (signal.aborted || !allowed()) return;

      const response = await fetch(collectUrl, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "content-type": "application/json" },
        signal: requestSignal,
        keepalive: payload.kind === "leave" || payload.kind === "visibility",
        body: JSON.stringify({ ...payload, collectToken: token.value }),
      });

      if (!response.ok) {
        token = undefined;
      }
    } catch {
      // Offline, ad blockers and server errors must never affect app actions.
      token = undefined;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abortRequest);
    }
  }

  function enqueue(payload: AnalyticsPayload) {
    if (state === "pending") {
      if (startup.length >= queueLimit) return;
      startup.push(payload);
      startupTimer ??= setTimeout(
        () => {
          discardStartup();
          clearVisit();
        },
        Math.max(0, startupDeadline - Date.now()),
      );

      return;
    }

    if (!allowed() || queue.pending >= queueLimit) return;
    const identified = { ...payload, userId: telemetryId };
    const signal = controller.signal;
    const currentQueue = queue;
    currentQueue.pending++;

    // A pagehide handler may be the last chance to start a keepalive fetch.
    // InsightFlare can reconcile an exit that arrives before its pageview.
    const urgent =
      payload.kind === "leave" &&
      payload.exitReason === "pagehide" &&
      token &&
      token.expiresAt > Date.now();

    const delivery = urgent
      ? send(identified, signal)
      : currentQueue.tail.then(() => send(identified, signal));

    const completed = delivery.finally(() => {
      currentQueue.pending--;
    });

    currentQueue.tail = urgent
      ? Promise.all([currentQueue.tail, completed]).then(() => {})
      : completed;
  }

  function base(current: Visit) {
    return {
      siteId: options.siteId,
      hostname: options.hostname,
      ...current,
      timestamp: Date.now(),
      visitorId: "",
      hash: "",
      title: "",
      referrerUrl: "",
    };
  }

  function clearVisit() {
    visit = undefined;
    hiddenAt = undefined;
    lastPathname = undefined;
  }

  function leave(exitReason: "route_change" | "pagehide") {
    if (!visit) return;
    const snapshot = base(visit);
    enqueue({
      ...snapshot,
      kind: "leave",
      exitReason,
      durationMs: Math.max(0, snapshot.timestamp - visit.startedAt),
    });
  }

  function page(pathname: string) {
    if (!canRecord() || (pathname === lastPathname && visit?.query === campaignQuery)) return;
    const pending = state === "pending" ? startup.length : queue.pending;

    if (pending >= queueLimit) {
      clearVisit();

      return;
    }

    // Reserve room for the incoming pageview in the bounded queue.
    if (pending < queueLimit - 1) leave("route_change");
    lastPathname = pathname;
    hiddenAt = undefined;
    visit = {
      pathname: redactPathname(pathname, options.routes),
      query: campaignQuery,
      visitId: crypto.randomUUID(),
      startedAt: Date.now(),
    };
    enqueue({ ...base(visit), kind: "pageview" });
  }

  function track<Event extends AnalyticsEvent>(
    event: Event,
    ...[context]: AnalyticsEventArgs<Event>
  ) {
    if (!canRecord() || !visit || !allowedAnalyticsEvents.has(event)) return;
    enqueue({
      ...base(visit),
      kind: "custom_event",
      eventId: crypto.randomUUID(),
      eventName: event,
      eventData: readEventData(event, context),
    });
  }

  return {
    /** Keep only the latest approved campaign in memory, until analytics is disabled. */
    captureCampaign(search: string) {
      if (!canRecord()) return;
      const campaign = readAnalyticsCampaign(search);

      if (campaign) campaignQuery = `?${new URLSearchParams(campaign)}`;
    },
    setEnabled(value: boolean, id?: string) {
      if (!value || !isTelemetryId(id) || !options.canCollect()) {
        disable();

        return;
      }

      if (state === "enabled" && telemetryId === id) return;

      if (state === "enabled") disable();
      const buffered = Date.now() < startupDeadline ? startup : [];

      if (state === "pending" && buffered.length === 0) {
        clearVisit();
      }

      discardStartup();
      telemetryId = id;
      state = "enabled";

      for (const payload of buffered) enqueue(payload);
    },
    page,
    visibility(hidden: boolean) {
      if (!canRecord() || !visit || hidden === (hiddenAt !== undefined)) return;

      // InsightFlare finalizes hidden visits after its 30-minute grace period.
      if (!hidden && hiddenAt !== undefined && Date.now() - hiddenAt > 30 * 60_000) {
        const pathname = lastPathname;
        clearVisit();

        if (pathname !== undefined) page(pathname);

        return;
      }

      hiddenAt = hidden ? Date.now() : undefined;
      enqueue({
        ...base(visit),
        kind: "visibility",
        visibilityState: hidden ? "hidden" : "visible",
      });
    },
    pagehide() {
      if (!canRecord() || !visit) return;
      leave("pagehide");
      clearVisit();
    },
    track,
    /** Useful for deterministic checks; collection remains fire-and-forget in the UI. */
    flush: () => queue.tail,
  };
}

export type Analytics = ReturnType<typeof createAnalytics>;
