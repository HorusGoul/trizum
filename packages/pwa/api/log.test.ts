import { afterEach, describe, expect, onTestFinished, test, vi } from "vite-plus/test";
import { generateAutomergeUrl, parseAutomergeUrl } from "@automerge/automerge-repo/slim";
import { configurePwaLogging, getLogger } from "../src/lib/log";
import { createBetterAuthLogger, getRedactedPath, workerLogger } from "./log";
import type { ApiEnv } from "./env";
import { createFeatureFlagsRoute } from "./routes/feature-flags";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Worker console logging", () => {
  test("redacts document IDs everywhere in emitted errors", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { documentId } = parseAutomergeUrl(generateAutomergeUrl());
    const cause = new TypeError(`Document ${documentId} is unavailable`);
    const error = new Error(`Could not load automerge:${documentId}`, { cause });
    error.stack = `${error.name}: ${error.message}\n    at loadPreview (worker.js:42:7)`;

    getLogger("api", "partySharePreview").warning(
      "Could not load party share preview: {errorMessage}",
      {
        error,
        errorMessage: error.message,
        requestId: "test-request",
        nested: [{ url: `https://trizum.app/party/${documentId}/share` }],
      },
    );

    // SAFETY: The JSON console formatter emits one string argument, as asserted above; the console spy retains the wider native signature.
    const output = warn.mock.calls[0]![0] as string;
    expect(output).not.toContain(documentId);
    expect(JSON.parse(output)).toMatchObject({
      level: "WARN",
      logger: "trizum.pwa.api.partySharePreview",
      properties: {
        requestId: "test-request",
        error: {
          name: "Error",
          message: "Could not load automerge:[REDACTED_DOCUMENT_ID]",
          stack: expect.stringContaining("at loadPreview (worker.js:42:7)"),
          cause: {
            name: "TypeError",
            message: "Document [REDACTED_DOCUMENT_ID] is unavailable",
          },
        },
      },
    });
    expect(error.message).toContain(documentId);
  });

  test("emits one readable JSON argument with structured error details", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cause = new TypeError("Connection closed");
    const error = new Error("Preview unavailable", { cause });

    getLogger("api", "partySharePreview").warning(
      "Could not load party share preview: {errorMessage}",
      { error, errorMessage: error.message, requestId: "test-request" },
    );

    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String));
    // SAFETY: The JSON console formatter emits one string argument, as asserted above; the console spy retains the wider native signature.
    const output = warn.mock.calls[0]![0] as string;
    expect(output).not.toMatch(/%[co]|color:/);
    expect(output).not.toContain(String.fromCharCode(27));
    expect(JSON.parse(output)).toMatchObject({
      "@timestamp": expect.any(String),
      level: "WARN",
      logger: "trizum.pwa.api.partySharePreview",
      message: expect.stringContaining("Preview unavailable"),
      properties: {
        requestId: "test-request",
        error: {
          name: "Error",
          message: error.message,
          stack: error.stack,
          cause: { name: "TypeError", message: cause.message, stack: cause.stack },
        },
      },
    });
  });

  test.each(["info", "error"] as const)("preserves %s console severity", (level) => {
    const output = vi.spyOn(console, level).mockImplementation(() => {});

    workerLogger[level]("Worker request completed", { status: 200 });

    expect(output).toHaveBeenCalledExactlyOnceWith(expect.any(String));
    // SAFETY: The JSON console formatter emits one string argument, as asserted above; the console spy retains the wider native signature.
    expect(JSON.parse(output.mock.calls[0]![0] as string)).toMatchObject({
      level: level.toUpperCase(),
      properties: { status: 200 },
    });
  });
});

describe("Worker session failure logging", () => {
  const SESSION_TOKEN = "sess_7mQ2xZ9vK4pL8nR3tW6yB1cD5fH0jA";

  /** A Better Auth database failure, whose cause carries the bound SQL parameters. */
  function createSessionLookupError() {
    const cause = Object.assign(
      new Error(`D1_ERROR: no such table: session; params: ["${SESSION_TOKEN}"]`),
      { query: "select * from session where token = ?", params: [SESSION_TOKEN] },
    );

    return Object.assign(new Error(`Failed query for ${SESSION_TOKEN}`, { cause }), {
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
      params: [SESSION_TOKEN],
    });
  }

  function spyOnConsole() {
    return (["debug", "info", "warn", "error", "log"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
  }

  function emitted(spies: ReturnType<typeof spyOnConsole>) {
    return spies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(" ")));
  }

  /**
   * The Worker logs from `info` up, which would drop a debug record before it
   * could be checked, so these tests let every level through and restore it after.
   */
  function logEveryLevel() {
    configurePwaLogging({ consoleFormat: "json", lowestLevel: "debug", reset: true });
    onTestFinished(() =>
      configurePwaLogging({ consoleFormat: "json", lowestLevel: "info", reset: true }),
    );
  }

  test("the flags route logs a fixed reason, never the session error", async () => {
    const spies = spyOnConsole();

    // SAFETY: The route reads nothing else from the environment before authentication fails.
    const response = await createFeatureFlagsRoute({
      authenticate: () => Promise.reject(createSessionLookupError()),
    }).fetch(
      new Request("https://trizum.test/", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `session=${SESSION_TOKEN}` },
        body: JSON.stringify({ context: { platform: "web" } }),
      }),
      {} as ApiEnv,
      {
        waitUntil: vi.fn<ExecutionContext["waitUntil"]>(),
        passThroughOnException: vi.fn<ExecutionContext["passThroughOnException"]>(),
        props: {},
      },
    );

    expect(response.status).toBe(503);

    const output = emitted(spies);

    expect(output.some((line) => line.includes("Feature flag session check failed"))).toBe(true);
    expect(output.some((line) => line.includes("session_lookup_failed"))).toBe(true);
    expect(output.join("\n")).not.toContain(SESSION_TOKEN);
  });

  test.each(["debug", "info", "warn", "error"] as const)(
    "Better Auth's %s logs keep only error names and codes",
    (level) => {
      logEveryLevel();
      const spies = spyOnConsole();
      const error = createSessionLookupError();

      createBetterAuthLogger().log(level, "Failed to get session", error, { error }, SESSION_TOKEN);

      const output = emitted(spies);

      expect(output.join("\n")).not.toContain(SESSION_TOKEN);
      expect(output).toHaveLength(1);
      expect(JSON.parse(output[0]!)).toMatchObject({ level: level.toUpperCase() });
      expect(JSON.parse(output[0]!)).toMatchObject({ message: "Better Auth log" });
      expect(JSON.parse(output[0]!).properties.args).toEqual([
        "[REDACTED]",
        { name: "Error", code: "INTERNAL_SERVER_ERROR", statusCode: 500 },
        { error: { name: "Error", code: "INTERNAL_SERVER_ERROR", statusCode: 500 } },
        "[REDACTED]",
      ]);
    },
  );

  test.each(["debug", "info", "warn", "error"] as const)(
    "Better Auth's %s logs never forward a raw first argument",
    (level) => {
      logEveryLevel();
      const spies = spyOnConsole();
      const logger = createBetterAuthLogger();

      logger.log(
        level,
        `Failed query: select * from session where token = ? params: [${SESSION_TOKEN}]`,
      );
      // Better Auth passes raw `Error` instances where its types declare a message.
      logger.log(level, createSessionLookupError());

      const output = emitted(spies);

      expect(output.join("\n")).not.toContain(SESSION_TOKEN);
      expect(output.join("\n")).not.toContain("select * from session");
      expect(output).toHaveLength(2);

      expect(output.map((line) => JSON.parse(line))).toMatchObject([
        { message: "Better Auth log", properties: { args: ["[REDACTED]"] } },
        {
          message: "Better Auth log",
          properties: {
            args: [{ name: "Error", code: "INTERNAL_SERVER_ERROR", statusCode: 500 }],
          },
        },
      ]);
    },
  );
});

describe("Worker path redaction", () => {
  test("redacts party document IDs from party page requests", () => {
    const path = getRedactedPath(new Request("https://trizum.app/party/abc123/share"));

    expect(path).toBe("/party/:partyId/share");
  });

  test("redacts party document IDs from generated image requests", () => {
    const path = getRedactedPath(new Request("https://trizum.app/api/og/party/abc123?v=1"));

    expect(path).toBe("/api/og/party/:partyId");
  });
});
