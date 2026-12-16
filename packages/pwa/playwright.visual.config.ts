import { defineConfig } from "@playwright/test";
import path from "node:path";
import base from "./playwright.config.ts";

import { host, serverURL } from "./scripts/localServer.ts";

const referenceDir = process.env.PLAYWRIGHT_REFERENCE_DIR;

if (!referenceDir && !process.env.PLAYWRIGHT_REFERENCE_URL)
  throw new Error(
    "Set PLAYWRIGHT_REFERENCE_DIR or PLAYWRIGHT_REFERENCE_URL for the reference build.",
  );

const referenceURL = serverURL("visual-reference");
const reference = new URL(referenceURL);

if (
  referenceDir &&
  (reference.protocol !== "http:" || reference.hostname !== host || !reference.port)
)
  throw new Error("Use http://127.0.0.1 with an explicit port for PLAYWRIGHT_REFERENCE_DIR.");

if (!base.use?.baseURL || new URL(base.use.baseURL).origin === reference.origin)
  throw new Error("Reference and candidate must have different origins.");

// Playwright workers read the reference URL when creating a second browser context.
process.env.PLAYWRIGHT_REFERENCE_URL = referenceURL;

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
    reference: process.env.VISUAL_REFERENCE_SHA ?? referenceURL,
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
    ...(referenceDir
      ? [
          {
            command: `vp run --filter @trizum/pwa preview --host 127.0.0.1 --port ${reference.port} --strictPort --outDir dist/client`,
            cwd: path.resolve(referenceDir),
            url: referenceURL,
            reuseExistingServer: false,
            timeout: 120_000,
          },
        ]
      : []),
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
