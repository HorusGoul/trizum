import type { Locator } from "@playwright/test";
import { activeScreen } from "./harness/activeScreen";
import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";
import { stableScreenshot } from "./harness/stableScreenshot";
import { expect, test } from "./harness/trizum.fixture";
import { attachVisualQaEvidence, inspectActiveScreenQa } from "./visual/qaGuardrails";

for (const viewport of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]) {
  test(`core screens fit at ${viewport.width}px`, async ({ page, harness }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
    await page.clock.setFixedTime(new Date("2026-02-15T12:00:00Z"));

    const party = await harness.seedJoinedParty({
      fixture: createImbalancedPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);

    async function check(name: string, target: Locator) {
      await test.step(name, async () => {
        await page.keyboard.press("Tab");
        await expect(target).toBeFocused();
        await stableScreenshot(page, "viewport");

        const report = await inspectActiveScreenQa(page, name);
        await attachVisualQaEvidence(testInfo, report);
        expect(report.viewport).toEqual(viewport);
        expect(report.controls).toBeGreaterThan(0);
        expect(report.focusedRing).toBeGreaterThan(0);
        expect(report.violations).toEqual([]);
        await expect(target).toBeFocused();
      });
    }

    await harness.gotoHome();
    await expect(screen.getByText("Weekend trip")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(screen.getByRole("tab", { name: "Parties" })).toBeFocused();
    await check("home", screen.getByRole("button", { name: "Add or create" }));

    await harness.goto("/settings");
    await expect(screen.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
    const back = screen.getByRole("button", { name: "Go Back" });
    await check("settings", back);

    await back.evaluate((button) => {
      // The glass header contains fixed descendants. Displace the probe relative to the viewport.
      button.closest("[data-stack-screen]")!.append(button);
      Object.assign(button.style, { position: "fixed", bottom: "-14px" });
    });
    const displaced = await inspectActiveScreenQa(page, "fixed-back");
    expect(displaced.violations).toContainEqual(
      expect.objectContaining({
        kind: "control-clipped",
        label: "Go Back",
        edge: "bottom",
        pixels: 14,
      }),
    );

    await harness.gotoParty(party.partyId, "expenses");
    await expect(screen.getByText("Cabin groceries")).toBeVisible();
    await check("party-expenses", back);

    await harness.gotoParty(party.partyId, "balances");
    await expect(screen.getByRole("heading", { name: "How should I balance?" })).toBeVisible();
    await check("party-balances", back);

    await harness.goto(`/party/${party.partyId}/add`);
    await expect(screen.getByRole("heading", { name: "New expense", exact: true })).toBeVisible();
    const checkbox = screen.getByRole("checkbox", { name: "Include all", exact: true });
    await checkbox.press("Shift+Tab");
    await expect(checkbox).not.toBeFocused();
    await check("expense-form", checkbox);

    await checkbox.evaluate((input) => {
      const label = input.closest("label");

      if (!label) throw new Error("Missing checkbox label");
      label.style.overflow = "clip";
    });
    const after = await inspectActiveScreenQa(page, "clipped-include-all");

    for (const edge of ["left", "top", "bottom"]) {
      expect(after.violations).toContainEqual(
        expect.objectContaining({
          kind: "focus-ring-clipped",
          label: "Include all",
          edge,
          pixels: 4,
        }),
      );
    }

    await expect(checkbox).toBeFocused();
  });
}

test("reports overflow and keyboard focus clipping only on the active surface", async ({
  page,
}) => {
  await page.setContent(`<!doctype html>
    <div data-stack-screen="1:parked" inert><button>Parked</button></div>
    <div data-stack-screen="2:flow"><button tabindex="-1">Covered</button></div>
    <div data-stack-layer="2"><div role="dialog">
      <span style="display:block;width:1px;height:1px;overflow:hidden"><input type="checkbox" tabindex="-1"></span>
      <div style="width:160px;height:40px;overflow:hidden">
        <input aria-label="Name" style="display:block;box-sizing:border-box;width:160px;height:40px;outline:3px solid red;outline-offset:2px">
      </div>
      <div role="listbox"><div role="option">Currency</div></div>
      <div style="width:110vw;height:10px"></div>
    </div></div>
  `);
  await page.keyboard.press("Tab");

  const field = page.getByRole("textbox", { name: "Name" });
  await expect(field).toBeFocused();

  const report = await inspectActiveScreenQa(page, "modal");
  expect(report.controls).toBe(2);
  expect(report.violations).toContainEqual(
    expect.objectContaining({ kind: "horizontal-overflow" }),
  );
  expect(report.violations).toContainEqual(
    expect.objectContaining({
      kind: "focus-ring-clipped",
      label: "Name",
      edge: "bottom",
      pixels: 5,
    }),
  );
  await expect(field).toBeFocused();
});

test("distinguishes fixed and nested clips from reachable controls without scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.setContent(`<!doctype html>
    <style>
      body { margin: 0 }
      button { display: block; width: 80px; height: 32px }
      .carousel { width: 200px; overflow-x: auto }
      .carousel button { margin-left: 320px }
    </style>
    <main data-stack-screen="1:flow">
      <div style="position:fixed;bottom:-14px"><button>Fixed</button></div>
      <button style="position:fixed;top:-50px">Offscreen</button>
      <div style="width:140px;overflow:clip"><div class="carousel"><button>Clipped</button></div></div>
      <div class="carousel"><button>Reachable</button></div>
      <div class="carousel" style="contain:paint"><button>Painted carousel</button></div>
      <div style="margin-top:800px;height:20px;overflow:clip"><button>Below clip</button></div>
      <button>Below fold</button>
    </main>`);
  const carousel = activeScreen(page).getByRole("button", { name: "Clipped" });
  await carousel.evaluate((button) => button.parentElement?.scrollTo(100, 0));
  const report = await inspectActiveScreenQa(page, "nested");
  expect(report.controls).toBe(7);
  expect(report.violations).toMatchObject([
    { kind: "control-clipped", label: "Fixed", edge: "bottom", pixels: 14 },
    { kind: "control-clipped", label: "Offscreen", edge: "top", pixels: 50 },
    { kind: "control-clipped", label: "Clipped", edge: "right", pixels: 60 },
    { kind: "control-clipped", label: "Below clip", edge: "bottom", pixels: 12 },
  ]);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await carousel.evaluate((button) => button.parentElement?.scrollLeft)).toBe(100);
});

test("fixed controls respect their containing block and paint clips", async ({ page }) => {
  const styles = [
    "transform: translateX(0px)",
    "translate: 0px",
    "scale: 1",
    "rotate: 0deg",
    "will-change: transform",
    "will-change: opacity, transform",
    "will-change: contain",
    "backdrop-filter: blur(2px)",
    "contain: layout",
  ].map((style) => `${style}; overflow: clip`);

  styles.push("contain: paint", "contain: strict", "contain: content", "content-visibility: auto");

  const clipped = [
    ...styles.map((style) => ({ style, pixels: 14 })),
    { style: "scale: 0.8; overflow: clip", pixels: 11.2 },
    { style: "scale: 1.2; overflow: clip", pixels: 16.8 },
  ];

  const cases = [
    ...clipped,
    { style: "contain: layout", pixels: 0 },
    { style: "will-change: contain", pixels: 0 },
  ];

  await page.setContent(`<!doctype html>
    <style>
      main { display: grid; grid-template-columns: repeat(4, 200px); gap: 40px; margin: 24px }
      section { height: 100px }
      button { position: fixed; width: 80px; height: 32px; bottom: 0; left: 0 }
      button + button { left: 100px; bottom: -14px }
    </style>
    <main data-stack-screen="1:flow">
      ${cases
        .map(
          ({ style }) => `<section style="${style}">
        <button>Inside</button><button aria-label="${style}">Outside</button>
      </section>`,
        )
        .join("")}
    </main>`);

  // Hit-test the lower edge independently of the inspector's geometry.
  const reachable = () =>
    page.getByRole("button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const { left, width, bottom } = button.getBoundingClientRect();

        return document.elementFromPoint(left + width / 2, bottom - 7) === button;
      }),
    );

  await expect.poll(reachable).toEqual(cases.flatMap(({ pixels }) => [true, pixels === 0]));

  const report = await inspectActiveScreenQa(page, "fixed-containing-blocks");
  expect(report.controls).toBe(cases.length * 2);
  expect(report.violations).toMatchObject(
    clipped.map(({ style, pixels }) => ({
      kind: "control-clipped",
      label: style,
      edge: "bottom",
      pixels,
    })),
  );
});

test("scaled scrollports measure travel, borders and focus in viewport pixels", async ({
  page,
}) => {
  await page.setContent(`<!doctype html>
    <style>
      section { width: 210px; margin: 30px; transform: scale(1.2, 0.8); transform-origin: top left }
      section:first-child { width: 145px; height: 90px; overflow: clip }
      div { width: 200px; height: 100px; overflow: auto; scrollbar-width: none; border: 5px solid }
      /* Keep the scroll extent independent of platform fonts and native button styling. */
      button {
        appearance: none; display: block; box-sizing: border-box;
        width: 80px; height: 32px; margin: 168px 0 0 320px; border: 0; padding: 0;
      }
      button:focus { outline: 5px solid red }
    </style>
    <main data-stack-screen="1:flow">
      <section><div><button aria-label="Masked"></button></div></section>
      <section><div><button aria-label="Reachable"></button></div></section>
    </main>`);
  const button = page.getByRole("button", { name: "Reachable" });
  await page.evaluate(() =>
    document.querySelectorAll("div").forEach((panel) => panel.scrollTo(75, 50)),
  );
  const report = await inspectActiveScreenQa(page, "scaled-scroll");
  expect(report.violations).toMatchObject([
    { kind: "control-clipped", label: "Masked", edge: "right", pixels: 72 },
    { kind: "control-clipped", label: "Masked", edge: "bottom", pixels: 12 },
  ]);
  await button.evaluate((element) => element.focus({ preventScroll: true }));
  const focused = await inspectActiveScreenQa(page, "scaled-ring");
  expect(focused.violations.filter(({ label }) => label === "Reachable")).toMatchObject([
    { kind: "focus-ring-clipped", edge: "right", pixels: 6 },
    { kind: "focus-ring-clipped", edge: "bottom", pixels: 4 },
  ]);
  expect(
    await button.evaluate((element) => [
      element.parentElement?.scrollLeft,
      element.parentElement?.scrollTop,
    ]),
  ).toEqual([75, 50]);
});
