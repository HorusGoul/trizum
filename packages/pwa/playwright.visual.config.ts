import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";
import { externalURL, previewServer } from "./scripts/localServer.ts";

const referenceDir = process.env.PLAYWRIGHT_REFERENCE_DIR;
const referenceURL = externalURL(process.env.PLAYWRIGHT_REFERENCE_URL);

if (!referenceDir && !referenceURL)
  throw new Error(
    "Set PLAYWRIGHT_REFERENCE_DIR or PLAYWRIGHT_REFERENCE_URL for the reference build.",
  );

export default defineConfig({
  ...base,
  testMatch: "**/visual/**/*.spec.ts",
  testIgnore: [],
  outputDir: "visual-results",
  snapshotPathTemplate: "{testDir}/../visual-results/reference/{projectName}/{testName}/{arg}{ext}",
  retries: 0,
  updateSnapshots: "none",
  workers: process.env.CI ? 2 : 4,
  reporter: [
    ["list"],
    ["html", { outputFolder: "visual-report", open: "never" }],
    ["./e2e/visual/reporter.ts"],
  ],
  metadata: {
    reference: process.env.VISUAL_REFERENCE_SHA ?? referenceURL ?? referenceDir,
    candidate: process.env.VISUAL_CANDIDATE_SHA ?? "working tree",
  },
  use: {
    ...base.use,
    trace: "retain-on-failure",
    timezoneId: "UTC",
    colorScheme: "dark",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  },
  webServer: [
    ...(Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : []),
    ...(referenceDir ? [{ ...previewServer("reference"), timeout: 120_000 }] : []),
  ],
  projects: (["chromium", "webkit"] as const).flatMap((browserName) => [
    {
      workers: browserName === "webkit" ? 1 : undefined,
      name: `${browserName}-mobile`,
      use: { browserName, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
    {
      workers: browserName === "webkit" ? 1 : undefined,
      name: `${browserName}-desktop`,
      use: {
        browserName,
        viewport: { width: 1280, height: 900 },
        isMobile: false,
        hasTouch: false,
      },
    },
  ]),
});
