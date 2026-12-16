/// <reference types="node" />

import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { host, serverURL } from "./scripts/localServer.ts";

const baseURL = serverURL("playwright");
const port = new URL(baseURL).port || "80";
const cwd = path.dirname(fileURLToPath(import.meta.url));

const webServerCommand = [
  ...(process.env.PLAYWRIGHT_SKIP_BUILD === "true"
    ? []
    : ["VITE_E2E_HARNESS=true VITE_APP_DISABLE_SENTRY=true vp run build"]),
  `vp run preview --host ${host} --port ${port} --strictPort --outDir dist/client`,
].join(" && ");

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/visual/**", "**/review/**"],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 2,
  reporter: process.env.CI ? [["github"], ["blob"], ["./scripts/playwrightTimings.ts"]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: webServerCommand,
        // A cold harness build can outlast the preview's startup budget on shared hosts.
        timeout: process.env.PLAYWRIGHT_SKIP_BUILD === "true" ? 60_000 : 240_000,
        url: baseURL,
        reuseExistingServer: false,
        cwd,
      },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
      },
    },
    {
      name: "webkit",
      // Concurrent WebKit expense journeys can miss assertions under CPU contention.
      workers: 1,
      use: {
        ...devices["Desktop Safari"],
      },
    },
  ],
});
