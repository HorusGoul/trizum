import { Repo } from "@automerge/automerge-repo";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { isTelemetryId } from "@trizum/analytics";
import * as Sentry from "@sentry/react";
import { Capacitor } from "@capacitor/core";
import { ensureTelemetryId, setPartyListId, type PartyList } from "#src/models/partyList.ts";
import {
  bindAnalytics,
  captureAnalyticsCampaign,
  initializeAnalytics,
  trackCloudSyncActivated,
  trackEvent,
  trackPage,
} from "./analytics.ts";
import {
  getTelemetryId,
  setTelemetryIdentity,
  sentryTelemetryIntegration,
  type TelemetryEnvelope,
} from "./telemetry.ts";

let repo: Repo;
let cleanups: (() => void)[];
let browser: EventTarget & { location: { hostname: string; origin: string; search: string } };

interface TestPrivacyPreferences {
  onLine: boolean;
  doNotTrack?: string;
  globalPrivacyControl?: boolean;
  webdriver?: boolean;
  userAgent?: string;
}

let preferences: TestPrivacyPreferences;
let fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;

beforeEach(() => {
  vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false);
  repo = new Repo({ network: [] });
  cleanups = [];
  browser = Object.assign(new EventTarget(), {
    location: { hostname: "trizum.app", origin: "https://trizum.app", search: "" },
  });
  preferences = { onLine: true };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("navigator", preferences);
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) =>
    init?.method === "POST"
      ? new Response(null, { status: 204 })
      : new Response(
          'globalThis["__insightflare_tracker_runtime_config__"] = {"siteId":"9cf3da44-3ae9-478d-95aa-7015e864557e","collectToken":"test.token.signature"};\n',
        ),
  );
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("VITE_APP_ENABLE_ANALYTICS", "true");
  initializeAnalytics(["/", "/settings", "/party/$partyId"]);
});

afterEach(async () => {
  for (const cleanup of cleanups.reverse()) cleanup();
  setTelemetryIdentity();
  await repo.shutdown();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function profile(enabled?: boolean) {
  // SAFETY: Synthetic document IDs only key the in-memory fixture; this test never decodes them or opens a network document.
  const initialProfile: PartyList = {
    id: "" as PartyList["id"],
    type: "partyList",
    username: "Alice",
    phone: "private",
    parties: {},
    participantInParties: {},
  };

  if (enabled !== undefined) initialProfile.usageAnalyticsEnabled = enabled;

  const handle = repo.create<PartyList>(initialProfile);

  handle.change((doc) => {
    doc.id = handle.documentId;
  });

  return handle;
}

function payloads() {
  // SAFETY: These POST bodies were JSON-encoded by the analytics client under test.
  return fetch.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([, init]) => JSON.parse(init?.body as string));
}

it.each([false, true])("uses the first-party proxy on native=%s", async (native) => {
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(native);
  browser.location.origin = native ? "capacitor://localhost" : "https://preview.trizum.app";
  initializeAnalytics(["/"]);
  cleanups.push(bindAnalytics(profile(), () => "/"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(1));
  const origin = native ? "https://trizum.app" : browser.location.origin;
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    new URL(`${origin}/api/spycat/script.js?siteId=9cf3da44-3ae9-478d-95aa-7015e864557e`),
    new URL(`${origin}/api/spycat/collect`),
  ]);
});

it.each([
  { webdriver: true, userAgent: "Mozilla/5.0 Chrome/156.0.8078.4 Safari/537.36" },
  { userAgent: "Mozilla/5.0 Chrome/156.0.8078.4 Safari/537.36 Playwright/trizum-screenshots" },
  { userAgent: "Mozilla/5.0 HeadlessChrome/156.0.8078.4 Safari/537.36" },
])("does not collect pageviews or events from automated browsers %o", async (automation) => {
  Object.assign(preferences, automation);
  const handle = profile();
  trackPage("/");
  trackEvent("party_joined");
  cleanups.push(bindAnalytics(handle, () => "/"));
  browser.dispatchEvent(new Event("focus"));
  trackEvent("party_balances_selected");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetch).not.toHaveBeenCalled();
  expect(handle.doc().telemetryId).toBeUndefined();
});

it.each([
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.4 Safari/537.36",
  "Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
])("collects ordinary browser traffic with an unmarked device user agent %s", async (userAgent) => {
  preferences.webdriver = false;
  preferences.userAgent = userAgent;
  cleanups.push(bindAnalytics(profile(), () => "/"));
  trackEvent("party_joined");
  await vi.waitFor(() => expect(payloads()).toHaveLength(2));
  expect(payloads()[1].eventName).toBe("party_joined");
});

it("rechecks automation detection after bootstrap before sending queued events", async () => {
  fetch.mockImplementationOnce(async () => {
    preferences.webdriver = true;

    return new Response(
      'globalThis["__insightflare_tracker_runtime_config__"] = {"siteId":"9cf3da44-3ae9-478d-95aa-7015e864557e","collectToken":"test.token.signature"};\n',
    );
  });
  cleanups.push(bindAnalytics(profile(), () => "/"));
  trackEvent("party_joined");
  await vi.waitFor(() => expect(preferences.webdriver).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetch).toHaveBeenCalledOnce();
  expect(payloads()).toEqual([]);
});

it("creates a random synced ID once and shares it with analytics and Sentry", async () => {
  const handle = profile();
  trackPage(`/party/${handle.documentId}?name=Alice`);
  trackEvent("party_created");
  expect(fetch).not.toHaveBeenCalled();
  cleanups.push(bindAnalytics(handle, () => `/party/${handle.documentId}?name=Alice`));
  const id = handle.doc().telemetryId;
  expect(isTelemetryId(id)).toBe(true);
  expect(id).not.toBe(handle.documentId);
  expect(ensureTelemetryId(handle)).toBe(id);
  expect(getTelemetryId()).toBe(id);
  expect(Sentry.getIsolationScope().getUser()).toEqual({ id });
  await vi.waitFor(() => expect(payloads()).toHaveLength(2));
  expect(payloads().every((payload) => payload.userId === id)).toBe(true);
  expect(JSON.stringify(payloads())).not.toMatch(/Alice|private/);
  expect(JSON.stringify(payloads())).not.toContain(handle.documentId);
  handle.change((doc) => {
    doc.username = "Bob";
  });
  expect(handle.doc().telemetryId).toBe(id);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(payloads()).toHaveLength(2);
});

it.each(["opt-out", "DNT", "GPC"])("does not generate or expose identity for %s", async (gate) => {
  const handle = profile(gate === "opt-out" ? false : true);

  if (gate === "DNT") preferences.doNotTrack = "1";

  if (gate === "GPC") preferences.globalPrivacyControl = true;
  trackPage("/");
  trackEvent("party_created");
  cleanups.push(bindAnalytics(handle, () => "/"));
  expect(handle.doc().telemetryId).toBeUndefined();
  expect(getTelemetryId()).toBeUndefined();
  expect(Sentry.getIsolationScope().getUser()).toEqual({});
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetch).not.toHaveBeenCalled();
});

it("immediately clears identity and pending events when opt-out arrives through sync", async () => {
  const handle = profile();
  cleanups.push(bindAnalytics(handle, () => "/"));
  trackEvent("party_created");
  const id = handle.doc().telemetryId;
  handle.change((doc) => {
    doc.usageAnalyticsEnabled = false;
  });
  expect(getTelemetryId()).toBeUndefined();
  expect(Sentry.getIsolationScope().getUser()).toEqual({});
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetch).not.toHaveBeenCalled();
  handle.change((doc) => {
    doc.usageAnalyticsEnabled = true;
  });
  expect(getTelemetryId()).toBe(id);
  await vi.waitFor(() => expect(payloads()).toHaveLength(1));
});

it("clears the old profile synchronously and counts activation against the destination once ready", async () => {
  const source = profile();
  const destination = profile();
  const unbind = bindAnalytics(source, () => "/settings");
  cleanups.push(unbind);
  trackEvent("party_created");
  setPartyListId(destination.documentId);
  expect(getTelemetryId()).toBeUndefined();
  expect(Sentry.getIsolationScope().getUser()).toEqual({});
  trackCloudSyncActivated(destination.documentId);
  trackEvent("settings_saved");
  unbind();
  cleanups.pop();
  cleanups.push(bindAnalytics(destination, () => "/settings"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(2));
  expect(payloads().map((payload) => payload.eventName)).toEqual([
    undefined,
    "cloud_sync_activated",
  ]);
  expect(payloads().every((payload) => payload.userId === destination.doc().telemetryId)).toBe(
    true,
  );
  browser.dispatchEvent(new Event("focus"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(payloads()).toHaveLength(2);
});

it("keeps offline logs correlated but drops offline analytics and refreshes the visit on reconnect", async () => {
  const handle = profile();
  preferences.onLine = false;
  cleanups.push(bindAnalytics(handle, () => "/settings"));
  expect(getTelemetryId()).toBe(handle.doc().telemetryId);
  trackEvent("settings_saved");
  preferences.onLine = true;
  browser.dispatchEvent(new Event("online"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(1));
  expect(payloads()[0].kind).toBe("pageview");
});

it("reuses the synced ID on another replica and converges concurrent lazy migrations", () => {
  const first = profile();
  const second = repo.clone(first);
  const firstId = ensureTelemetryId(first);
  const secondId = ensureTelemetryId(second);
  expect(firstId).not.toBe(secondId);
  first.merge(second);
  second.merge(first);
  expect(ensureTelemetryId(first)).toBe(ensureTelemetryId(second));
  const synced = repo.clone(first);
  expect(ensureTelemetryId(synced)).toBe(first.doc().telemetryId);
});

it("repairs malformed stored identities without transmitting them", async () => {
  const handle = profile();
  handle.change((doc) => {
    doc.telemetryId = handle.documentId;
  });
  cleanups.push(bindAnalytics(handle, () => "/"));
  expect(isTelemetryId(handle.doc().telemetryId)).toBe(true);
  await vi.waitFor(() => expect(payloads()).toHaveLength(1));
  expect(JSON.stringify(payloads())).not.toContain(handle.documentId);
});

it("strips buffered Sentry user, log and session identities after privacy signals or profile changes", () => {
  const firstId = crypto.randomUUID();
  setTelemetryIdentity(() => firstId);

  type EnvelopeClient = Parameters<typeof sentryTelemetryIntegration.setup>[0];

  const on = vi.fn<EnvelopeClient["on"]>();
  sentryTelemetryIntegration.setup({ on });
  const beforeEnvelope = on.mock.calls[0][1];

  const timestamp = "2026-01-01T00:00:00.000Z";

  const envelope = (): TelemetryEnvelope[] => [
    [
      { event_id: "event-id", sent_at: timestamp },
      [[{ type: "event" }, { user: { id: firstId }, message: "failure" }]],
    ],
    [
      {},
      [
        [
          { type: "log", item_count: 1, content_type: "application/vnd.sentry.items.log+json" },
          {
            items: [
              {
                timestamp: 0,
                level: "info",
                body: "Test log",
                attributes: {
                  "user.id": { value: firstId, type: "string" },
                  telemetryId: { value: firstId, type: "string" },
                },
              },
            ],
          },
        ],
      ],
    ],
    [
      { sent_at: timestamp },
      [
        [
          { type: "session" },
          {
            did: firstId,
            sid: "session-id",
            init: false,
            timestamp,
            started: timestamp,
            status: "ok",
            errors: 0,
          },
        ],
      ],
    ],
    [
      { sent_at: timestamp },
      [
        [
          { type: "sessions" },
          { aggregates: [Object.assign({ started: timestamp }, { did: firstId })] },
        ],
      ],
    ],
  ];

  const allowed = envelope();
  allowed.forEach(beforeEnvelope);
  expect(JSON.stringify(allowed)).toContain(firstId);
  preferences.globalPrivacyControl = true;
  expect(getTelemetryId()).toBeUndefined();
  const blocked = envelope();
  blocked.forEach(beforeEnvelope);
  expect(JSON.stringify(blocked)).not.toContain(firstId);
  expect(JSON.stringify(blocked)).toContain("session-id");
  preferences.globalPrivacyControl = false;
  setTelemetryIdentity(() => crypto.randomUUID());
  const switched = envelope();
  switched.forEach(beforeEnvelope);
  expect(JSON.stringify(switched)).not.toContain(firstId);
});

it("does not replay activation rejected by destination preferences after re-enabling", async () => {
  const source = profile();
  const destination = profile(false);
  const unbind = bindAnalytics(source, () => "/settings");
  setPartyListId(destination.documentId);
  trackCloudSyncActivated(destination.documentId);
  unbind();
  cleanups.push(bindAnalytics(destination, () => "/settings"));
  destination.change((doc) => {
    doc.usageAnalyticsEnabled = true;
  });
  await vi.waitFor(() => expect(payloads()).toHaveLength(1));
  expect(payloads()[0].kind).toBe("pageview");
});

it("preserves initial and validated native campaign labels through join redirects", async () => {
  const campaign = "?utm_source=mcp&utm_medium=ai_app&utm_campaign=party_handoff";
  browser.location.search = `${campaign}&code=secret&name=Alice`;
  initializeAnalytics(["/", "/party/$partyId", "/party/$partyId/continue"]);
  browser.location.search = "?redirectTo=private";
  cleanups.push(bindAnalytics(profile(), () => "/party/group/continue"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(1));
  expect(payloads()[0].query).toBe(campaign);
  captureAnalyticsCampaign(campaign.replace("mcp", "chatgpt"));
  trackPage("/party/group");
  trackEvent("ai_handoff_web_continue_requested");
  await vi.waitFor(() => expect(payloads()).toHaveLength(4));
  expect(payloads()[3].query).toBe(campaign.replace("mcp", "chatgpt"));
  expect(JSON.stringify(payloads())).not.toMatch(/private|secret|Alice|group/);
});

it("reports visibility and page exit, then resumes a restored page with a new visit", async () => {
  const page = { hidden: false };
  vi.stubGlobal("document", page);
  cleanups.push(bindAnalytics(profile(), () => "/"));
  page.hidden = true;
  browser.dispatchEvent(new Event("visibilitychange"));
  page.hidden = false;
  browser.dispatchEvent(new Event("visibilitychange"));
  browser.dispatchEvent(new Event("pagehide"));
  browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await vi.waitFor(() => expect(payloads()).toHaveLength(5));
  const [first, hidden, visible, leave, restored] = payloads();
  expect(hidden).toMatchObject({
    kind: "visibility",
    visibilityState: "hidden",
    visitId: first.visitId,
  });
  expect(visible).toMatchObject({
    kind: "visibility",
    visibilityState: "visible",
    visitId: first.visitId,
  });
  expect(leave).toMatchObject({ kind: "leave", visitId: first.visitId });
  expect(restored.kind).toBe("pageview");
  expect(restored.visitId).not.toBe(first.visitId);
});

it("starts a fresh visit after opening in the background for over 30 minutes", async () => {
  const page = { hidden: true };
  vi.stubGlobal("document", page);
  Object.assign(browser, { document: page });
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
  cleanups.push(bindAnalytics(profile(), () => "/"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(2));
  expect(payloads()[1]).toMatchObject({ kind: "visibility", visibilityState: "hidden" });
  now.mockReturnValue(Date.now() + 31 * 60_000);
  page.hidden = false;
  browser.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(3));
  now.mockReturnValue(Date.now() + 1000);
  browser.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(() => expect(payloads()).toHaveLength(4));
  const [first, , restored, exit] = payloads();
  expect(restored.visitId).not.toBe(first.visitId);
  expect(exit).toMatchObject({ kind: "leave", durationMs: 1000, visitId: restored.visitId });
});
