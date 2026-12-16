import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { checkLayout, evidenceName } from "../e2e/visual/qaGuardrails";
import VisualReporter from "../e2e/visual/reporter";

const viewport = { width: 360, height: 640 };
const bounds = { top: 10, left: 20, right: 180, bottom: 60 };
const control = { label: "Save", bounds, clips: [] };
const clip = { name: "panel", bounds, x: "hidden", y: "clip" };

test("page width tolerates rounding but catches real overflow", () => {
  expect(checkLayout("home", viewport, 361, []).violations).toEqual([]);
  expect(checkLayout("home", viewport, 380, []).violations).toMatchObject([
    { kind: "horizontal-overflow", edge: "right", pixels: 20 },
  ]);
});

test("normal vertical scrolling is allowed, horizontal displacement is reported", () => {
  const wide = { ...control, bounds: { ...bounds, left: -7, bottom: 670 } };
  expect(checkLayout("home", viewport, 360, [wide]).violations).toMatchObject([
    { kind: "control-clipped", edge: "left", pixels: 7 },
  ]);
});

test("a carousel can reveal an item but cannot undo nested clipping", () => {
  const carousel = { ...clip, x: "auto", y: "scroll" };
  const button = { ...control, bounds: { ...bounds, right: 400, bottom: 70 }, clips: [carousel] };
  expect(checkLayout("home", viewport, 360, [button]).violations).toEqual([]);
  expect(
    checkLayout("home", viewport, 360, [{ ...button, clips: [clip, carousel] }]).violations,
  ).toMatchObject([
    { kind: "control-clipped", edge: "right", pixels: 220 },
    { kind: "control-clipped", edge: "bottom", pixels: 10 },
  ]);
});

test.each([
  [4, "none", 4],
  [0, "rgb(0, 0, 0) 0px 0px 0px 5px, rgb(0, 0, 0) 0px 3px 4px 8px", 5],
  [0, "rgba(0, 0, 0, 0) 0px 0px 0px 5px", 0],
  [-2, "rgb(0, 0, 0) 0px 0px 0px 6px inset", 0],
  [0, "rgb(0, 0, 0) 0px 2px 6px 3px", 0],
] as const)("checks outline %s and shadow %s", (outline, shadow, pixels) => {
  const button = { ...control, clips: [clip], focus: { outline, shadow } };
  const { violations } = checkLayout("home", viewport, 360, [button]);
  expect(violations).toHaveLength(pixels ? 4 : 0);

  for (const violation of violations) {
    expect(violation).toMatchObject({ kind: "focus-ring-clipped", ancestor: "panel", pixels });
  }
});

test("local evidence is escaped and stays out of the trusted PR report", async ({
  onTestFinished,
}) => {
  const outputDir = await mkdtemp(join(tmpdir(), "visual-qa-"));
  onTestFinished(() => rm(outputDir, { recursive: true, force: true }));

  const reporter = new VisualReporter({ outputDir });
  reporter.onBegin({ metadata: { reference: "main", candidate: "candidate" } });
  const qa = checkLayout("<script>bad()</script>", viewport, 380, [control]);
  reporter.onTestEnd(
    { parent: { project: () => ({ name: "chromium" }) }, titlePath: () => ["en", "home"] },
    {
      status: "failed",
      errors: [],
      attachments: [
        {
          name: evidenceName,
          body: Buffer.from(JSON.stringify(qa)),
          contentType: "application/json",
        },
      ],
    },
  );
  await reporter.onExit();
  const html = await readFile(join(outputDir, "comparison.html"), "utf8");
  expect(html).toContain("&lt;script&gt;bad()");
  expect(html).not.toContain("<script>bad()");
  expect(JSON.parse(await readFile(join(outputDir, "summary.json"), "utf8"))).toMatchObject({
    comparisons: [{ qa }],
  });
  expect(
    JSON.parse(await readFile(join(outputDir, "github-report", "report.json"), "utf8")),
  ).toEqual({
    version: 1,
    reference: "main",
    candidate: "candidate",
    total: 1,
    passed: 0,
    failures: [{ project: "chromium", test: "en / home", status: "failed" }],
  });
});
