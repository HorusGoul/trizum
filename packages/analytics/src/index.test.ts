import { z } from "zod";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  createAnalytics,
  MCP_HANDOFF_CAMPAIGN,
  hasPrivacySignal,
  type AnalyticsAppContext,
  type AnalyticsEvent,
  type AnalyticsPayload,
} from "./index.js";
import { redactPathname } from "./privacy.js";
import { readCollectConfig, readCollectToken } from "./insightflare.js";

const telemetryId = "d97261e3-d471-4960-86e6-e205d1d84c7a";
const siteId = "test-site";

const routes = [
  "/",
  "/settings",
  "/redeem",
  "/party/$partyId",
  "/party/$partyId/expense/$expenseId",
];

const documentId = "2f9VysjLKxYjBX7hQKQhEy1T2A5B";

const bootstrap = (site = siteId) =>
  '"use strict";globalThis["__insightflare_tracker_runtime_config__"] = ' +
  JSON.stringify({ siteId: site, collectToken: "test.token.signature", ignoreDoNotTrack: true }) +
  ';\nthrow new Error("This code must never execute");';

function harness(endpoint = "https://analytics.example") {
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) =>
    init?.method === "POST" ? new Response(null, { status: 204 }) : new Response(bootstrap()),
  );

  const canCollect = vi.fn<() => boolean>(() => true);

  const client = createAnalytics({
    siteId,
    endpoint,
    hostname: "trizum.app",
    routes,
    fetch,
    canCollect,
  });

  // SAFETY: These bodies were emitted by the analytics client under test; POST payload assertions below verify their contract.
  const payloads = () =>
    fetch.mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([, init]) => JSON.parse(requestBodySchema.parse(init?.body)) as AnalyticsPayload);

  return { client, fetch, canCollect, payloads };
}

describe("privacy boundary", () => {
  it.each([
    [`/party/${documentId}`, "/party/:redacted"],
    [
      `/party/${documentId}/expense/${documentId}@secret?name=Alice#token`,
      "/party/:redacted/expense/:redacted",
    ],
    ["/party/%61%75%74%6F%6D%65%72%67%65%3Asecret", "/party/:redacted"],
    ["/redeem?code=PRIVATE#secret", "/redeem"],
    ["/settings/", "/settings"],
    ["/Alice/email@example.com", "/:unknown"],
    ["/", "/"],
  ])("redacts %s", (input, expected) => {
    expect(redactPathname(input, routes)).toBe(expected);
  });

  it.each([{ doNotTrack: "1" }, { doNotTrack: "yes" }, { globalPrivacyControl: true }])(
    "honors privacy signal %o",
    (signal) => expect(hasPrivacySignal(signal)).toBe(true),
  );

  it("does not treat DNT 0 as an opt-out", () => {
    expect(hasPrivacySignal({ doNotTrack: "0", globalPrivacyControl: false })).toBe(false);
  });

  it("parses only matching JSON configuration and never evaluates SDK code", () => {
    expect(readCollectToken(bootstrap(), siteId)).toBe("test.token.signature");
    expect(readCollectToken(bootstrap("other-site"), siteId)).toBeUndefined();
    expect(readCollectToken("alert('sdk changed')", siteId)).toBeUndefined();
    expect(
      readCollectToken(bootstrap().replace('"test.token.signature"', "evil()"), siteId),
    ).toBeUndefined();
  });
});

describe("campaign attribution", () => {
  const campaign = `?${new URLSearchParams(MCP_HANDOFF_CAMPAIGN)}`;

  it("keeps approved startup attribution through join redirects without sending private query data", async () => {
    const { client, fetch, payloads } = harness();
    client.captureCampaign(
      `${campaign}&partyId=${documentId}&code=secret&name=Alice&utm_content=private`,
    );
    client.page(`/party/${documentId}/continue`);
    client.captureCampaign("?redirectTo=private&name=Alice");
    client.page(`/party/${documentId}`);
    client.track("ai_handoff_web_continue_requested");
    await client.flush();
    expect(fetch).not.toHaveBeenCalled();
    client.setEnabled(true, telemetryId);
    await client.flush();
    expect(payloads()).toHaveLength(4);
    expect(payloads().every((payload) => payload.query === campaign)).toBe(true);
    expect(payloads()[3]).toMatchObject({
      eventName: "ai_handoff_web_continue_requested",
      eventData: {},
    });
    expect(JSON.stringify(payloads())).not.toMatch(/Alice|secret|private|2f9Vysj/);
  });

  it("snapshots each visit's campaign and detects a new campaign on the same route", async () => {
    const { client, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    client.captureCampaign(campaign);
    client.page("/settings");
    client.page("/settings");
    client.captureCampaign(campaign.replace("mcp", "chatgpt"));
    client.page("/settings");
    await client.flush();
    expect(payloads().map((payload) => payload.query)).toEqual([
      "",
      "",
      campaign,
      campaign,
      campaign.replace("mcp", "chatgpt"),
    ]);
  });

  it.each(["opt-out", "privacy", "profile"])("clears attribution on %s", async (reason) => {
    const { client, canCollect, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.captureCampaign(campaign);

    if (reason === "privacy") {
      canCollect.mockReturnValue(false);
      client.captureCampaign(campaign);
      canCollect.mockReturnValue(true);
    } else if (reason === "opt-out") {
      client.setEnabled(false);
      client.captureCampaign(campaign);
    } else {
      client.setEnabled(true, crypto.randomUUID());
    }

    if (reason !== "profile") client.setEnabled(true, telemetryId);
    client.page("/settings");
    await client.flush();
    expect(payloads()).toHaveLength(1);
    expect(payloads()[0].query).toBe("");
  });
});

describe("analytics collection", () => {
  it("uses the v7 site configuration without executing the SDK or forwarding its endpoint", async () => {
    const script =
      '(cfg=>{throw Error("never execute");var S={version:"7"};})({"site":"test-site","endpoint":"https://other.example/submit","sdkBuild":"4155ba9e295ffa83"});';

    expect(readCollectConfig(script, "other")).toBeUndefined();
    expect(readCollectConfig(script.replace("test-site", "{"), siteId)).toBeUndefined();
    const { client, fetch, payloads } = harness();
    fetch.mockResolvedValueOnce(new Response(script));
    client.setEnabled(true, telemetryId);
    client.page("/");
    await client.flush();
    expect(fetch.mock.calls[1][0]).toEqual(new URL("https://analytics.example/collect"));
    expect(payloads()[0]).not.toHaveProperty("collectToken");
  });

  it("closes visits once with elapsed milliseconds and the original redacted context", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);

    try {
      const { client, fetch, payloads } = harness();
      client.setEnabled(true, telemetryId);
      client.page(`/party/${documentId}`);
      now.mockReturnValue(3500);
      client.page("/settings");
      now.mockReturnValue(4500);
      client.pagehide();
      client.pagehide();
      await client.flush();
      const [first, route, second, exit] = payloads();
      expect(payloads()).toHaveLength(4);
      expect(route).toMatchObject({
        ...first,
        kind: "leave",
        timestamp: 3500,
        durationMs: 2500,
        exitReason: "route_change",
      });
      expect(exit).toMatchObject({
        ...second,
        kind: "leave",
        timestamp: 4500,
        durationMs: 1000,
        exitReason: "pagehide",
      });
      expect(fetch.mock.calls.at(-1)?.[1]?.keepalive).toBe(true);
      expect(JSON.stringify(payloads())).not.toContain(documentId);
    } finally {
      now.mockRestore();
    }
  });

  it("starts a fresh visit after the hidden timeout and respects opt-out", async () => {
    vi.useFakeTimers();

    try {
      const { client, payloads } = harness();
      client.setEnabled(true, telemetryId);
      client.page("/");
      client.visibility(true);
      client.visibility(true);
      vi.advanceTimersByTime(31 * 60_000);
      client.visibility(false);
      await client.flush();
      client.setEnabled(false);
      client.visibility(true);
      client.pagehide();
      await client.flush();
      expect(payloads().map((p) => p.kind)).toEqual(["pageview", "visibility", "pageview"]);
      expect(payloads()[0].visitId).not.toBe(payloads()[2].visitId);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["https://trizum.app/api/spycat", "https://trizum.app/api/spycat/"])(
    "keeps proxy paths and uses readable CORS responses for %s",
    async (endpoint) => {
      const { client, fetch, payloads } = harness(endpoint);
      client.setEnabled(true, telemetryId);
      client.page(`/party/${documentId}`);
      client.track("party_created");
      await client.flush();
      expect(fetch.mock.calls[0][0]).toEqual(
        new URL("https://trizum.app/api/spycat/script.js?siteId=test-site"),
      );
      expect(payloads()).toHaveLength(2);

      for (const [url, init] of fetch.mock.calls.filter(([, init]) => init?.method === "POST")) {
        expect(url).toEqual(new URL("https://trizum.app/api/spycat/collect"));
        expect(init).toMatchObject({
          mode: "cors",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          headers: { "content-type": "application/json" },
        });
      }
    },
  );

  it("collects on WebViews without AbortSignal static helpers", async () => {
    vi.stubGlobal("AbortSignal", {});

    try {
      const { client, payloads } = harness();
      client.setEnabled(true, telemetryId);
      client.page("/settings");
      client.track("settings_saved");
      await client.flush();
      expect(payloads().map((payload) => payload.kind)).toEqual(["pageview", "custom_event"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aborts stalled requests after five seconds without rejecting app actions", async () => {
    vi.useFakeTimers();

    try {
      const { client, fetch } = harness();
      fetch.mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("Aborted")), {
              once: true,
            });
          }),
      );
      client.setEnabled(true, telemetryId);
      client.page("/settings");
      await vi.advanceTimersByTimeAsync(5000);
      await expect(client.flush()).resolves.toBeUndefined();
      expect(fetch).toHaveBeenCalledOnce();
      expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends only safe page metadata and approved events with no extra properties", async () => {
    const { client, fetch, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page(`/party/${documentId}?name=Alice#secret`);
    client.track("expense_created");
    // SAFETY: Deliberately bypass the event union to verify runtime rejection of document identifiers.
    client.track(documentId as AnalyticsEvent);

    for (const name of ["__proto__", "constructor", "toString", { name: "expense_created" }]) {
      // SAFETY: Deliberately supply unsupported event names and an object to verify the runtime allowlist.
      client.track(name as AnalyticsEvent);
    }

    await client.flush();
    expect(fetch).toHaveBeenCalledTimes(3);
    const [page, event] = payloads();
    expect(page).toEqual({
      kind: "pageview",
      siteId,
      hostname: "trizum.app",
      pathname: "/party/:redacted",
      visitId: expect.any(String),
      startedAt: expect.any(Number),
      timestamp: expect.any(Number),
      visitorId: "",
      userId: telemetryId,
      query: "",
      hash: "",
      title: "",
      referrerUrl: "",
      collectToken: "test.token.signature",
    });
    expect(event).toMatchObject({
      kind: "custom_event",
      eventName: "expense_created",
      eventData: {},
      visitId: page.visitId,
    });
    expect(JSON.stringify(payloads())).not.toContain(documentId);
    expect(JSON.stringify(payloads())).not.toContain("Alice");

    for (const [, init] of fetch.mock.calls) {
      expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    }
  });

  it("sends only the validated app version and platform for app-context events", async () => {
    const { client, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page("/");
    client.track("forced_update_shown", { appVersion: "1.15.0", platform: "android" });

    // SAFETY: Deliberately smuggle extra keys and invalid values past the type to verify the runtime allowlist.
    const unsafe = JSON.parse(
      '{"appVersion":"1.15.0 Alice","platform":"windows","email":"alice@example.com"}',
    ) as AnalyticsAppContext;

    client.track("forced_update_requested", unsafe);
    // SAFETY: Deliberately pass a non-string to verify only its validated text is sent, and a non-canonical version to verify it is dropped.
    client.track(
      "forced_update_requested",
      JSON.parse('{"appVersion":["1.2.3"],"platform":"web"}') as AnalyticsAppContext,
    );
    client.track("forced_update_requested", { appVersion: "01.2.3", platform: "web" });
    // SAFETY: Deliberately attach context to an event that accepts none to verify it is dropped.
    client.track("party_pinned" as "forced_update_shown", {
      appVersion: "1.15.0",
      platform: "ios",
    });
    await client.flush();

    expect(
      payloads()
        .slice(1)
        .map(({ eventName, eventData }) => ({ eventName, eventData })),
    ).toEqual([
      {
        eventName: "forced_update_shown",
        eventData: { appVersion: "1.15.0", platform: "android" },
      },
      { eventName: "forced_update_requested", eventData: {} },
      { eventName: "forced_update_requested", eventData: { appVersion: "1.2.3", platform: "web" } },
      { eventName: "forced_update_requested", eventData: { platform: "web" } },
      { eventName: "party_pinned", eventData: {} },
    ]);
    expect(JSON.stringify(payloads())).not.toMatch(/Alice|alice@example|windows/);
  });

  it("deduplicates router notifications but counts different documents using the same template", async () => {
    const { client, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page("/party/first");
    client.page("/party/first");
    client.page("/party/second");
    await client.flush();
    const [first, leave, second] = payloads();
    expect(payloads()).toHaveLength(3);
    expect(leave).toMatchObject({
      kind: "leave",
      exitReason: "route_change",
      visitId: first.visitId,
      pathname: first.pathname,
    });
    expect(first.pathname).toBe(second.pathname);
    expect(first.visitId).not.toBe(second.visitId);
  });

  it("starts a fresh current-route visit on reconnect without replaying offline activity", async () => {
    const { client, canCollect, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    await client.flush();
    const previousVisit = payloads()[0].visitId;
    canCollect.mockReturnValue(false);
    client.setEnabled(false);
    client.page(`/party/${documentId}`);
    client.track("party_pinned");
    canCollect.mockReturnValue(true);
    client.setEnabled(true, telemetryId);
    client.page(`/party/${documentId}`);
    client.track("party_unpinned");
    await client.flush();
    expect(payloads()).toHaveLength(3);
    expect(payloads()[1]).toMatchObject({ kind: "pageview", pathname: "/party/:redacted" });
    expect(payloads()[1].visitId).not.toBe(previousVisit);
    expect(payloads()[2]).toMatchObject({
      eventName: "party_unpinned",
      pathname: "/party/:redacted",
      visitId: payloads()[1].visitId,
    });
  });

  it("establishes a visit after an offline cold launch", async () => {
    const { client, canCollect, payloads } = harness();
    canCollect.mockReturnValue(false);
    client.page("/settings");
    client.track("settings_saved");
    canCollect.mockReturnValue(true);
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    client.track("settings_saved");
    await client.flush();
    expect(payloads().map((payload) => payload.kind)).toEqual(["pageview", "custom_event"]);
    expect(payloads()[1]).toMatchObject({ pathname: "/settings", eventName: "settings_saved" });
  });

  it("rechecks privacy signals before bootstrap and collection", async () => {
    const { client, canCollect, fetch, payloads } = harness();
    client.setEnabled(true, telemetryId);
    canCollect.mockReturnValue(false);
    client.page("/");
    await client.flush();
    expect(fetch).not.toHaveBeenCalled();
    canCollect.mockReturnValue(true);
    fetch.mockImplementationOnce(async () => {
      canCollect.mockReturnValue(false);

      return new Response(bootstrap());
    });
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    await client.flush();
    expect(fetch).toHaveBeenCalledOnce();
    expect(payloads()).toHaveLength(0);
  });

  it("aborts pending bootstrap and discards queued events on opt-out", async () => {
    const { client, fetch, payloads } = harness();
    let resolve!: (response: Response) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    client.setEnabled(true, telemetryId);
    client.page("/");
    client.track("party_created");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    client.setEnabled(false);
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    resolve(new Response(bootstrap()));
    await client.flush();
    expect(payloads()).toHaveLength(0);
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    await client.flush();
    expect(payloads()).toHaveLength(1);
  });

  it.each(["network", "http", "format"])("fails closed on %s failures", async (failure) => {
    const { client, fetch, payloads } = harness();
    fetch.mockImplementation(async () => {
      if (failure === "network") throw new Error("offline");

      return new Response("unexpected", { status: failure === "http" ? 503 : 200 });
    });
    client.setEnabled(true, telemetryId);
    client.page("/");
    await expect(client.flush()).resolves.toBeUndefined();
    expect(payloads()).toHaveLength(0);
  });

  it("starts a keepalive exit before a pending custom event completes", async () => {
    const { client, fetch, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page("/");
    await client.flush();
    let finish!: (response: Response) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    client.track("party_created");
    await vi.waitFor(() => expect(payloads()).toHaveLength(2));
    client.pagehide();
    expect(payloads()[2]).toMatchObject({ kind: "leave", visitId: payloads()[0].visitId });
    expect(fetch.mock.calls.at(-1)?.[1]?.keepalive).toBe(true);
    finish(new Response(null, { status: 204 }));
    await client.flush();
  });

  it("drops the previous visit when navigation exceeds the queue limit", async () => {
    const { client, payloads } = harness();
    client.setEnabled(true, telemetryId);
    client.page("/");

    for (let index = 0; index < 100; index++) client.track("expense_created");
    client.page("/settings");
    await client.flush();
    client.track("settings_saved");
    client.pagehide();
    await client.flush();
    expect(payloads()).toHaveLength(20);
    client.page("/settings");
    await client.flush();
    expect(payloads()[20]).toMatchObject({ kind: "pageview", pathname: "/settings" });
  });
});

describe("startup buffering and telemetry identity", () => {
  it("flushes sanitized startup activity in order with its original timestamps", async () => {
    const { client, fetch, payloads } = harness();
    client.page(`/party/${documentId}?name=Alice#secret`);
    client.track("party_created");
    // SAFETY: Deliberately supply a private unsupported event while collection is disabled to verify no request is emitted.
    client.track("Alice" as AnalyticsEvent);
    const recordedBy = Date.now();
    await client.flush();
    expect(fetch).not.toHaveBeenCalled();
    client.setEnabled(true, telemetryId);
    client.page(`/party/${documentId}?name=Alice#secret`);
    await client.flush();
    expect(payloads().map(({ kind }) => kind)).toEqual(["pageview", "custom_event"]);

    for (const payload of payloads()) {
      expect(payload).toMatchObject({ userId: telemetryId, pathname: "/party/:redacted" });
      expect(payload.timestamp).toBeLessThanOrEqual(recordedBy);
    }

    expect(JSON.stringify(payloads())).not.toMatch(/Alice|secret|2f9Vysj/);
  });

  it("drops startup and explicitly disabled activity on opt-out", async () => {
    const { client, payloads } = harness();
    client.page("/");
    client.track("party_created");
    client.setEnabled(false);
    client.page("/settings");
    client.track("settings_saved");
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    await client.flush();
    expect(payloads()).toHaveLength(1);
    expect(payloads()[0].kind).toBe("pageview");
  });

  it("expires the startup buffer after ten seconds and starts a fresh visit", async () => {
    vi.useFakeTimers();

    try {
      const { client, payloads } = harness();
      client.page("/settings");
      client.track("settings_saved");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(vi.getTimerCount()).toBe(0);
      client.track("party_created");
      client.setEnabled(true, telemetryId);
      client.page("/settings");
      await client.flush();
      expect(payloads()).toHaveLength(1);
      expect(payloads()[0].kind).toBe("pageview");
    } finally {
      vi.useRealTimers();
    }
  });

  it("bounds the startup buffer to twenty events", async () => {
    const { client, payloads } = harness();
    client.page("/");

    for (let i = 0; i < 100; i++) client.track("party_created");
    client.setEnabled(true, telemetryId);
    await client.flush();
    expect(payloads()).toHaveLength(20);
  });

  it("discards buffered activity when a privacy signal blocks collection", async () => {
    const { client, canCollect, fetch, payloads } = harness();
    client.page("/");
    client.track("party_created");
    canCollect.mockReturnValue(false);
    client.setEnabled(true, telemetryId);
    await client.flush();
    expect(fetch).not.toHaveBeenCalled();
    canCollect.mockReturnValue(true);
    client.setEnabled(true, telemetryId);
    client.page("/settings");
    await client.flush();
    expect(payloads()).toHaveLength(1);
  });

  it.each([undefined, documentId, "Alice", "00000000-0000-0000-0000-000000000000"])(
    "rejects invalid telemetry identity %s",
    async (id) => {
      const { client, fetch } = harness();
      client.page("/");
      client.setEnabled(true, id);
      client.page("/settings");
      await client.flush();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("cancels old-profile work without attaching a new ID to it or blocking the new queue", async () => {
    const { client, fetch, payloads } = harness();
    let resolve!: (response: Response) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    client.setEnabled(true, telemetryId);
    client.page("/");

    for (let i = 0; i < 30; i++) client.track("party_created");
    const previousQueue = client.flush();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const nextId = crypto.randomUUID();
    client.setEnabled(true, nextId);
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    client.page("/settings");
    client.track("settings_saved");
    await client.flush();
    resolve(new Response(bootstrap()));
    await previousQueue;
    expect(payloads().map(({ userId }) => userId)).toEqual([nextId, nextId]);
    expect(payloads()[1].eventName).toBe("settings_saved");
  });
});

const requestBodySchema = z.string().catch("null");
