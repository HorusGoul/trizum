import { execFileSync } from "node:child_process";
import { resolveConfig } from "vite-plus";
import { expect, it } from "vite-plus/test";
import { externalURL, portlessServer, previewServer } from "./localServer.ts";

it.each(["server", "preview"] as const)("keeps the Vite %s on its registered port", async (key) => {
  const routed = { PORTLESS_URL: "https://branch.trizum.localhost", PORT: "4123" };

  const resolve = async (env: NodeJS.ProcessEnv, port?: number) => {
    const config = await resolveConfig(
      { configFile: false, plugins: [portlessServer(env)], [key]: { port } },
      "serve",
      "development",
      "development",
      key === "preview",
    );

    return config[key];
  };

  await expect(resolve(routed)).resolves.toMatchObject({ port: 4123, strictPort: true });
  await expect(resolve(routed, 4123)).resolves.toMatchObject({ port: 4123, strictPort: true });
  await expect(resolve(routed, 4201)).rejects.toThrow("PORTLESS_APP_PORT");
  await expect(resolve({ PORTLESS: "0" }, 4201)).resolves.toMatchObject({ port: 4201 });
});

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

it.each([
  ["candidate", "PLAYWRIGHT_TEST_BASE_URL", "https://branch.trizum-test.localhost"],
  ["reference", "PLAYWRIGHT_REFERENCE_URL", "http://trizum-reference.localhost:1355"],
] as const)("waits for the %s listener before exposing its Portless URL", (target, key, url) => {
  const { wait, command } = previewServer(target);
  const started = `Preview: ${url}\n`;

  expect(command).toContain("portless run --name");
  expect(command).toContain("exec ./node_modules/.bin/vp preview");
  expect(command).toContain('--port "$PORT" --strictPort');
  expect(command).not.toContain("--force");
  expect(wait.stdout.test(started)).toBe(false);
  expect(wait.stdout.test("Local: http://127.0.0.1:4123/")).toBe(false);
  expect(
    wait.stdout.exec(started + "Compiling...\n  ➜  Local: http://127.0.0.1:4123/")?.groups,
  ).toEqual({ [key]: url });
});

it("uses the same private server for local and CI runs, including gallery captures", () => {
  const local = readConfig({});
  expect(local).toMatchObject({
    workers: 2,
    projects: [{ name: "chromium" }, { name: "webkit", workers: 1 }],
    webServer: {
      reuseExistingServer: false,
      command: expect.stringContaining("VITE_E2E_HARNESS=true"),
      timeout: 240_000,
    },
  });
  expect(readConfig({ CI: "true" }).webServer).toEqual(local.webServer);
  expect(readConfig({}, "playwright.review.config.ts").webServer).toEqual(local.webServer);
});

it("skips only the build for prebuilt tests and skips startup for an external URL", () => {
  expect(readConfig({ PLAYWRIGHT_SKIP_BUILD: "true" }).webServer).toMatchObject({
    command: previewServer("candidate").command,
    timeout: 60_000,
  });

  const baseURL = "https://preview.example.org/app";
  const external = readConfig({ PLAYWRIGHT_BASE_URL: baseURL });
  expect(external).toMatchObject({ use: { baseURL } });
  expect(external).not.toHaveProperty("webServer");
  expect(() => externalURL("file:///tmp/x")).toThrow("HTTP");
});

it("starts the reference through the candidate's Portless installation", () => {
  const config = readConfig(
    { PLAYWRIGHT_REFERENCE_DIR: "/tmp/old checkout" },
    "playwright.visual.config.ts",
  );

  expect(config.webServer).toMatchObject([
    { command: expect.stringContaining("--name trizum-test "), reuseExistingServer: false },
    { command: expect.stringContaining("--name trizum-reference "), reuseExistingServer: false },
  ]);
  expect(config.webServer[1].command).toContain('cd "$PLAYWRIGHT_REFERENCE_DIR/packages/pwa"');
});
