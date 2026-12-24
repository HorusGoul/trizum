import { openStorage } from "@trizum/storage";
import { initializeStorage } from "./storage.ts";
import * as Sentry from "@sentry/react";
import { getSentrySink } from "@logtape/sentry";
import { configureTrizumLogging, getTrizumLogger } from "@trizum/logging";
import { sentryDocumentIdRedaction, sentryLoggerConfig } from "@trizum/logging/sentry";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { setTelemetryIdentity, sentryTelemetryIntegration } from "./telemetry.ts";

const documentId = "p3u5PhN9wrNpsGCwfkeef2LzF9";
const partyUrl = `https://trizum.app/party/${documentId}`;

type CapturedEnvelope = [header: unknown, items: [header: { type: string }, payload: unknown][]];

afterEach(async () => {
  configureTrizumLogging({ surface: "pwa", lowestLevel: null, reset: true });
  await Sentry.close();
  Sentry.getCurrentScope().clear();
  Sentry.getIsolationScope().clear();
  setTelemetryIdentity();
  vi.unstubAllGlobals();
});

test("captures the AdMob console message and diagnostic as its own Sentry event", async () => {
  const envelopes = initializeRecordingClient();
  configureTrizumLogging({
    surface: "pwa",
    reset: true,
    surfaceSinks: ["sentry"],
    extraSinks: { sentry: getSentrySink() },
  });
  getTrizumLogger("pwa", "components", "AdvertisingController").error("AdMob operation failed", {
    platform: "ios",
    stage: "consent",
    code: "unknown",
  });
  await Sentry.flush(2000);

  const events = envelopes
    .flatMap(([, items]) => items)
    .filter(([header]) => header.type === "event");

  expect(events).toHaveLength(1);
  expect(events[0][1]).toMatchObject({
    level: "error",
    logentry: { message: "AdMob operation failed" },
    extra: { platform: "ios", stage: "consent", code: "unknown" },
  });
});

test("routes warning and higher records to Sentry with redaction and original severity", async () => {
  const envelopes = initializeRecordingClient();
  configureTrizumLogging({
    surface: "pwa",
    lowestLevel: "debug",
    reset: true,
    extraSinks: { sentry: getSentrySink() },
    extraLoggers: [sentryLoggerConfig],
  });
  const logger = getTrizumLogger("pwa", "test");
  logger.debug("Debug stays local");
  logger.info("Info stays local");
  logger.warning("Image fallback {documentId}", { documentId });
  logger.error("Upload failed");
  logger.fatal("Storage unavailable");
  expect(await Sentry.flush(2000)).toBe(true);
  const items = envelopes.flatMap(([, envelopeItems]) => envelopeItems);
  expect(JSON.stringify(envelopes)).not.toContain(documentId);
  expect(JSON.stringify(envelopes)).not.toContain("stays local");
  expect(items.find(([header]) => header.type === "log")?.[1]).toMatchObject({
    items: [
      { level: "warn", body: expect.stringContaining("[REDACTED_DOCUMENT_ID]") },
      { level: "error", body: "Upload failed" },
      { level: "fatal", body: "Storage unavailable" },
    ],
  });
  expect(
    items.flatMap(([header, payload]) => (header.type === "event" ? [payload] : [])),
  ).toMatchObject([{ level: "error" }, { level: "fatal" }]);
});

function initializeRecordingClient() {
  const envelopes: CapturedEnvelope[] = [];
  Sentry.init({
    ...sentryDocumentIdRedaction,
    integrations: [...sentryDocumentIdRedaction.integrations, sentryTelemetryIntegration],
    dsn: "https://public@example.com/1",
    release: "telemetry-test",
    defaultIntegrations: false,
    enableLogs: true,
    tracesSampleRate: 1,
    sendClientReports: false,
    transport: () => ({
      send: async (envelope) => {
        envelopes.push(envelope);

        return { statusCode: 200 };
      },
      flush: async () => true,
    }),
  });

  return envelopes;
}

test("shares telemetry identity with Sentry and removes buffered log and session identity on opt-out", async () => {
  vi.stubGlobal("navigator", {});
  const envelopes = initializeRecordingClient();
  const id = crypto.randomUUID();
  setTelemetryIdentity(() => id);
  Sentry.captureMessage("Identified error");
  Sentry.logger.warn("Identified log");
  Sentry.startSession();
  Sentry.captureSession();
  await Sentry.flush(2000);
  const identified = envelopes.flatMap(([, items]) => items);
  expect(identified.find(([header]) => header.type === "event")?.[1]).toMatchObject({
    user: { id },
  });
  expect(identified.find(([header]) => header.type === "session")?.[1]).toMatchObject({ did: id });
  expect(JSON.stringify(identified.find(([header]) => header.type === "log")?.[1])).toContain(id);

  envelopes.length = 0;
  Sentry.logger.warn("Buffered before opt-out", { telemetryId: id });
  setTelemetryIdentity();
  Sentry.captureSession();
  Sentry.captureMessage("Unidentified error");
  await Sentry.flush(2000);
  expect(envelopes.flatMap(([, items]) => items.map(([header]) => header.type))).toEqual(
    expect.arrayContaining(["event", "log", "session"]),
  );
  expect(JSON.stringify(envelopes)).not.toContain(id);
});

test("removes document IDs from outgoing Sentry errors, breadcrumbs, logs, and traces", async () => {
  const envelopes = initializeRecordingClient();
  Sentry.addBreadcrumb({ category: "navigation", data: { to: partyUrl } });
  expect(JSON.stringify(Sentry.getCurrentScope().getScopeData().breadcrumbs)).not.toContain(
    documentId,
  );
  Sentry.getCurrentScope().addEventProcessor((event) => ({
    ...event,
    request: { url: partyUrl, headers: { Referer: partyUrl } },
  }));
  Sentry.setContext("party", { url: partyUrl, documentId });
  Sentry.setTag("partyDocumentId", documentId);
  const error = new TypeError(`Document ${documentId} is unavailable`);
  error.stack = `TypeError: ${error.message}\n    at loadParty (https://trizum.app/assets/app.js:42:7)`;
  Sentry.captureException(error, { extra: { nested: { url: partyUrl } } });
  Sentry.logger.warn(`Could not load ${documentId}`, { partyUrl, operation: "loadParty" });
  Sentry.startSpan({ name: partyUrl, op: "navigation", forceTransaction: true }, () => {
    Sentry.startSpan({ name: `Fetch ${partyUrl}`, op: "http.client" }, (span) => {
      span.setAttribute("http.url", partyUrl);
    });
  });
  expect(await Sentry.flush(2000)).toBe(true);

  const payloads = envelopes.flatMap(([, items]) =>
    items.map(([header, payload]) => ({ header, payload })),
  );

  expect(payloads.map(({ header }) => header.type)).toEqual(
    expect.arrayContaining(["event", "log", "transaction"]),
  );
  expect(JSON.stringify(envelopes)).not.toContain(documentId);
  const event = payloads.find(({ header }) => header.type === "event")!.payload;
  expect(event).toMatchObject({
    level: "error",
    contexts: {
      trace: {
        trace_id: expect.stringMatching(/^[a-f0-9]{32}$/),
        span_id: expect.stringMatching(/^[a-f0-9]{16}$/),
      },
    },
    request: { url: "https://trizum.app/party/[REDACTED_DOCUMENT_ID]" },
    exception: {
      values: [
        {
          type: "TypeError",
          value: "Document [REDACTED_DOCUMENT_ID] is unavailable",
          stacktrace: {
            frames: [
              expect.objectContaining({
                filename: "https://trizum.app/assets/app.js",
                lineno: 42,
                colno: 7,
              }),
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      { category: "navigation", data: { to: "https://trizum.app/party/[REDACTED_DOCUMENT_ID]" } },
    ],
  });
  expect(payloads.find(({ header }) => header.type === "log")!.payload).toMatchObject({
    items: [{ level: "warn", body: "Could not load [REDACTED_DOCUMENT_ID]" }],
  });
  expect(payloads.find(({ header }) => header.type === "transaction")!.payload).toMatchObject({
    transaction: "https://trizum.app/party/[REDACTED_DOCUMENT_ID]",
    spans: [
      {
        description: "Fetch https://trizum.app/party/[REDACTED_DOCUMENT_ID]",
        data: { "http.url": "https://trizum.app/party/[REDACTED_DOCUMENT_ID]" },
      },
    ],
  });
  expect(error.message).toContain(documentId);
});

test("redacts scope and per-log attributes without changing the application scope", async () => {
  const envelopes = initializeRecordingClient();
  Sentry.setAttribute("partyDocumentId", documentId);
  const attributes = { partyUrl };
  Sentry.logger.warn("Membership unavailable", attributes);
  expect(await Sentry.flush(2000)).toBe(true);

  expect(JSON.stringify(envelopes)).not.toContain(documentId);
  expect(envelopes[0]![1][0]![1]).toMatchObject({
    items: [
      {
        body: "Membership unavailable",
        attributes: {
          partyDocumentId: { value: "[REDACTED_DOCUMENT_ID]", type: "string" },
          partyUrl: { value: "https://trizum.app/party/[REDACTED_DOCUMENT_ID]", type: "string" },
        },
      },
    ],
  });
  expect(Sentry.getIsolationScope().getScopeData().attributes?.partyDocumentId).toBe(documentId);
  expect(attributes.partyUrl).toBe(partyUrl);
});

test("preserves formatted log text and template attributes while redacting parameters", async () => {
  const envelopes = initializeRecordingClient();
  const message = Sentry.logger.fmt`Document ${documentId} unavailable`;
  Sentry.logger.warn(message);
  expect(await Sentry.flush(2000)).toBe(true);

  expect(JSON.stringify(envelopes)).not.toContain(documentId);
  expect(envelopes[0]![1][0]![1]).toMatchObject({
    items: [
      {
        body: "Document [REDACTED_DOCUMENT_ID] unavailable",
        attributes: {
          "sentry.message.template": { value: "Document %s unavailable", type: "string" },
          "sentry.message.parameter.0": { value: "[REDACTED_DOCUMENT_ID]", type: "string" },
        },
      },
    ],
  });
  expect(String(message)).toBe(`Document ${documentId} unavailable`);
});

test("removes password-reset credentials from outgoing request telemetry", async () => {
  const envelopes = initializeRecordingClient();
  const token = "synthetic-reset-credential%2Fprivate";
  const request = new Request(`https://trizum.app/api/auth/reset-password/${token}`);
  const path = new URL(request.url).pathname;
  const name = `GET ${path}`;
  Sentry.addBreadcrumb({ category: "navigation", data: { to: request.url } });
  Sentry.captureEvent({
    message: "Reset failed",
    transaction: name,
    request: { url: request.url },
  });
  Sentry.logger.warn("Reset callback failed", { url: request.url });
  Sentry.startSpan({ name, op: "http.server", forceTransaction: true }, () => {
    Sentry.startSpan({ name, op: "http.client" }, (span) => {
      span.setAttribute("url.full", request.url);
      span.setAttribute("url.path", path);
    });
  });
  expect(await Sentry.flush(2000)).toBe(true);

  const output = JSON.stringify(envelopes);
  const items = envelopes.flatMap(([, payloads]) => payloads);
  expect(items.map(([header]) => header.type)).toEqual(
    expect.arrayContaining(["event", "log", "transaction"]),
  );
  expect(output).not.toContain(token);
  expect(output).not.toContain("synthetic-reset-credential");
  expect(output).toContain("/api/auth/reset-password/[REDACTED_RESET_TOKEN]");
  expect(items.find(([header]) => header.type === "transaction")?.[1]).toMatchObject({
    transaction: "GET /api/auth/reset-password/[REDACTED_RESET_TOKEN]",
    spans: [
      {
        description: "GET /api/auth/reset-password/[REDACTED_RESET_TOKEN]",
        data: {
          "url.full": "https://trizum.app/api/auth/reset-password/[REDACTED_RESET_TOKEN]",
          "url.path": "/api/auth/reset-password/[REDACTED_RESET_TOKEN]",
        },
      },
    ],
  });
});

test("storage startup reports a redacted error and opens recovery only on fatal failure", async () => {
  const envelopes = initializeRecordingClient();
  configureTrizumLogging({
    surface: "pwa",
    reset: true,
    surfaceSinks: ["sentry"],
    extraSinks: { sentry: getSentrySink() },
  });
  const recovery = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  const ready = await initializeStorage(recovery, async () => {
    throw new Error("documents/" + documentId + "/ secret-token");
  });

  expect(ready).toBe(false);
  expect(recovery).toHaveBeenCalledOnce();

  const offline = await initializeStorage(recovery, async (options) => {
    options.onError(new Error("Protected session unavailable"));

    return openStorage({ ...options, native: null });
  });

  expect(offline).toBe(true);
  expect(recovery).toHaveBeenCalledOnce();
  await Sentry.flush(2000);

  const events = envelopes
    .flatMap(([, items]) => items)
    .filter(([header]) => header.type === "event");

  expect(events).toHaveLength(2);
  expect(events.map(([, event]) => event)).toMatchObject([
    { logentry: { message: "Storage initialization failed" } },
    { logentry: { message: "Protected session unavailable" } },
  ]);
  expect(JSON.stringify(envelopes)).not.toContain(documentId);
  expect(JSON.stringify(envelopes)).not.toContain("secret-token");
});
