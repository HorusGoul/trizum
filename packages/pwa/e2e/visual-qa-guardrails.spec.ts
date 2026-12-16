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

    async function check(name: string) {
      await test.step(name, async () => {
        await stableScreenshot(page, "viewport");

        const report = await inspectActiveScreenQa(page, name);
        await attachVisualQaEvidence(testInfo, report);
        expect(report.viewport).toEqual(viewport);
        expect(report.controls).toBeGreaterThan(0);
        expect(report.violations).toEqual([]);
      });
    }

    await harness.gotoHome();
    await expect(screen.getByText("Weekend trip")).toBeVisible();
    await page.keyboard.press("Tab");
    await check("home");

    await harness.goto("/settings");
    await expect(screen.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await check("settings");

    await harness.gotoParty(party.partyId, "expenses");
    await expect(screen.getByText("Cabin groceries")).toBeVisible();
    await check("party-expenses");

    await harness.gotoParty(party.partyId, "balances");
    await expect(screen.getByRole("heading", { name: "How should I balance?" })).toBeVisible();
    await check("party-balances");

    await harness.goto(`/party/${party.partyId}/add`);
    await expect(screen.getByRole("heading", { name: "New expense", exact: true })).toBeVisible();
    await check("expense-form");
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
