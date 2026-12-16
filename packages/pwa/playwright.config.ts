/// <reference types="node" />

import { defineConfig, devices } from "@playwright/test";
import { externalURL, previewServer } from "./scripts/localServer.ts";

const baseURL = externalURL(process.env.PLAYWRIGHT_BASE_URL);
const preview = previewServer("candidate");
const prebuilt = process.env.PLAYWRIGHT_SKIP_BUILD === "true";

// Playwright request fixtures run in Node workers outside the Portless child.
// Let them use the same locally trusted CA as the browsers.
if (!baseURL) process.env.NODE_USE_SYSTEM_CA ??= "1";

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
  webServer: baseURL
    ? undefined
    : {
        ...preview,
        command: prebuilt
          ? preview.command
          : `VITE_E2E_HARNESS=true VITE_APP_DISABLE_SENTRY=true vp run build && ${preview.command}`,
        timeout: prebuilt ? 60_000 : 240_000,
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
