import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

/** Captures every screen in dark and light mode for the visual review gallery. */
export default defineConfig({
  ...base,
  testMatch: "**/review/**/*.spec.ts",
  testIgnore: [],
  outputDir: "visual-review/.playwright",
  retries: 0,
  workers: 4,
  forbidOnly: false,
  reporter: "list",
  use: {
    ...base.use,
    trace: "off",
    screenshot: "off",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "en",
    timezoneId: "UTC",
    reducedMotion: "reduce",
  },
  webServer:
    base.webServer && !Array.isArray(base.webServer)
      ? { ...base.webServer, reuseExistingServer: true }
      : base.webServer,
  projects: [{ name: "review", use: { browserName: "chromium" } }],
});
