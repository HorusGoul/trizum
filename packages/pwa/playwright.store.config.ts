import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

export default defineConfig({
  ...base,
  testMatch: "**/store/*.capture.ts",
  outputDir: "test-results/store",
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  reporter: "list",
  retries: 0,
});
