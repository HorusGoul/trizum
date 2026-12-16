import { execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempDisposableSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { z } from "zod";
import { serverArgs, serverURL } from "./localServer.ts";

const services = ["dev", "preview", "playwright", "review", "visual-reference"] as const;

it("keeps local services separate and stable per checkout while retaining CI defaults", () => {
  const local = services.map((service) => serverURL(service, {}, "/checkout/a"));
  expect(new Set(local).size).toBe(services.length);

  for (const service of services) {
    const url = serverURL(service, {}, "/checkout/a");
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(serverURL(service, { CI: "false" }, "/checkout/a")).toBe(url);
    expect(serverURL(service, {}, "/checkout/b")).not.toBe(url);
  }

  expect(services.map((service) => new URL(serverURL(service, { CI: "true" })).port)).toEqual([
    "5173",
    "4173",
    "4173",
    "4310",
    "4174",
  ]);
});

it("uses the CLI port before PORT and requires strict binding with a single port", () => {
  for (const flag of [["--port", "4201"], ["--port=4201"], ["-p", "4201"]]) {
    const { args } = serverArgs(
      "preview",
      ["--", "--outDir", "dist/client", ...flag, "--strictPort"],
      { PORT: "4202" },
    );

    expect(args).toEqual([
      "--outDir",
      "dist/client",
      "--host",
      "127.0.0.1",
      "--port",
      "4201",
      "--strictPort",
    ]);
  }

  expect(serverArgs("dev", ["--host=localhost"], { PORT: "4203" }).args).toEqual([
    "--host=localhost",
    "--port",
    "4203",
    "--strictPort",
  ]);
  expect(serverArgs("review", [], { VISUAL_REVIEW_PORT: "4204" }).port).toBe(4204);
  expect(serverArgs("dev", [], { PORT: "80" }).port).toBe(80);
});

it("rejects malformed, dynamic or non-strict port settings", () => {
  for (const port of ["", "0", "65536", "22.2", "0x1234", "1e2", "42;exit"])
    expect(() => serverArgs("dev", ["--port", port])).toThrow("Invalid port");

  expect(() => serverArgs("dev", ["--no-strictPort"])).toThrow("strict port");
  expect(() => serverURL("review", { VISUAL_REVIEW_PORT: "oops" })).toThrow("Invalid port");
  expect(() => serverURL("playwright", { PLAYWRIGHT_BASE_URL: "file:///tmp/x" })).toThrow("HTTP");
});

// Load the real config in a fresh process with no inherited CI or server overrides.
function readConfig(env: NodeJS.ProcessEnv, config = "playwright.config.ts") {
  const script = `import config from "../${config}"; process.stdout.write(JSON.stringify(config));`;

  return JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
      cwd: import.meta.dirname,
      env,
      encoding: "utf8",
    }),
  );
}

it("matches CLI discovery and starts a private preview with bounded browser workers", () => {
  const url = execFileSync(process.execPath, ["localServer.ts", "url", "playwright"], {
    cwd: import.meta.dirname,
    env: {},
    encoding: "utf8",
  }).trim();

  expect(readConfig({})).toMatchObject({
    workers: 2,
    projects: [{ name: "chromium" }, { name: "webkit", workers: 1 }],
    use: { baseURL: url },
    webServer: {
      url,
      reuseExistingServer: false,
      timeout: 240_000,
      command: expect.stringContaining("VITE_E2E_HARNESS=true"),
    },
  });
});

it("refuses a busy gallery port and never reuses a foreign preview for captures", async () => {
  expect(readConfig({}, "playwright.review.config.ts")).toMatchObject({
    webServer: { reuseExistingServer: false },
  });

  using output = mkdtempDisposableSync(join(tmpdir(), "trizum-review-"));
  await using listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = z.object({ port: z.number() }).parse(listener.address());

  const attempt = spawnSync(process.execPath, ["../e2e/review/server.ts"], {
    cwd: import.meta.dirname,
    env: { VISUAL_REVIEW_PORT: String(port), VISUAL_REVIEW_DIR: output.path },
    timeout: 3000,
    encoding: "utf8",
  });

  expect(attempt.status).toBe(1);
  expect(attempt.stderr).toContain("EADDRINUSE");
  expect(listener.listening).toBe(true);
});

it("honors prebuilt previews and only skips startup for an explicit external target", () => {
  const url = "http://127.0.0.1:4188";

  expect(
    readConfig({ PLAYWRIGHT_SKIP_BUILD: "true", PLAYWRIGHT_PORT: "4188", CI: "true" }),
  ).toMatchObject({
    use: { baseURL: url },
    webServer: {
      url,
      timeout: 60_000,
      command: "vp run preview --host 127.0.0.1 --port 4188 --strictPort --outDir dist/client",
      reuseExistingServer: false,
    },
  });

  const baseURL = "https://preview.example.org/app";
  const external = readConfig({ PLAYWRIGHT_BASE_URL: baseURL, PLAYWRIGHT_PORT: "invalid" });
  expect(external).toMatchObject({ use: { baseURL } });
  expect(external).not.toHaveProperty("webServer");
});

it("uses a separate strict visual reference preview with an explicit reference checkout", () => {
  expect(
    readConfig({ PLAYWRIGHT_REFERENCE_DIR: "/tmp/reference" }, "playwright.visual.config.ts"),
  ).toMatchObject({
    webServer: [
      { url: serverURL("playwright", {}), reuseExistingServer: false },
      { url: serverURL("visual-reference", {}), reuseExistingServer: false },
    ],
  });
});
