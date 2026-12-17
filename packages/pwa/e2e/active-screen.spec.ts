import {
  activeDialog,
  activeMenu,
  activeOverlay,
  activeScreen,
  expectSaveAndNavigationComplete,
  waitForAppWorkerReady,
  waitForNavigationComplete,
  waitForStackSettled,
} from "./harness/activeScreen";
import {
  createPartyFixture,
  createSettlementPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { ExpenseEditorPage } from "./pages/expense-editor.page";
import { PartyPage } from "./pages/party.page";
import { openLicenses } from "./review/licenses";

test.describe("Active-screen test framework", () => {
  test("ignores retained and exiting overlays but finds body portals and sheet siblings", async ({
    page,
  }) => {
    await page.setContent(`
      <div data-stack-layer="1" inert>
        <div role="dialog" aria-label="Review"></div>
        <div role="application" aria-label="Calculator"></div>
      </div>
      <div data-stack-screen="1:parked"></div>
      <div data-stack-screen="2:flow" inert></div>
      <div data-stack-layer="2">
        <div data-exiting><div role="menu"></div></div>
        <div role="dialog" aria-label="Review">Current sheet</div>
      </div>
      <div role="application" aria-label="Calculator">Desktop</div>
    `);

    await expect(activeScreen(page)).toHaveCount(0);
    await expect(activeMenu(page)).toHaveCount(0);
    await expect(activeDialog(page, "Review")).toHaveText("Current sheet");
    await expect(activeOverlay(page, "application", "Calculator")).toHaveText("Desktop");
  });

  for (const viewport of [
    { width: 360, height: 640 },
    { width: 1280, height: 800 },
  ]) {
    test(`limits duplicate controls to the active screen at ${viewport.width}px`, async ({
      harness,
      page,
    }) => {
      await page.setViewportSize(viewport);

      const { partyId } = await harness.seedJoinedParty({
        fixture: createSettlementPartyFixture(),
        memberParticipantId: defaultParticipants.blair.id,
      });

      const screen = activeScreen(page);
      const party = new PartyPage(page);
      const detail = new ExpenseDetailPage(page);
      const editor = new ExpenseEditorPage(page);
      const title = "Cabin groceries";

      await harness.navigate(`/party/${partyId}?tab=expenses`);
      await party.expectLoaded(partyId, "Weekend trip");
      await party.openExpenseInLog(title);

      // The detail and retained expense log both render the title.
      const parked = page.locator('[data-stack-screen$=":parked"]');
      await expect(parked.getByText(title, { exact: true }).first()).toBeAttached();
      await expect(screen).toHaveCount(1);
      await expect(screen.getByText(title, { exact: true })).toHaveCount(1);
      await expect(detail.backButton).toHaveCount(1);
      await expect(detail.menuButton).toHaveCount(1);
      const detailPath = new URL(page.url()).pathname;

      await detail.openEdit();
      // Only the covered detail still has this heading. Neither the expense log
      // nor the retiring screen can satisfy a check on the active editor.
      await expect(parked.locator("h1").filter({ hasText: title })).toHaveCount(1);
      await expect(screen).toHaveCount(1);
      await expect(screen.getByText(title, { exact: true })).toHaveCount(0);
      await expect(editor.titleField).toHaveValue(title);
      await expect(editor.backButton).toHaveCount(1);

      await editor.goBack();
      await waitForNavigationComplete(page, detailPath, { heading: title });
      await detail.openDeleteConfirmation();
      await detail.cancelDelete();
      await detail.goBack();
      await waitForNavigationComplete(page, `/party/${partyId}`, { heading: "Weekend trip" });
      await expect(party.expenseRow(title)).toBeVisible();
    });
  }

  test("scopes menus and dialogs to the active overlay layer", async ({ harness, page }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createSettlementPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);
    const menu = activeMenu(page);
    const party = new PartyPage(page);
    const detail = new ExpenseDetailPage(page);

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await party.openExpenseInLog("Cabin groceries");
    await detail.expectLoaded(partyId, "Cabin groceries", "60");

    // The covered screen keeps an inert overlay layer in the DOM.
    await expect(page.locator("[data-stack-layer][inert]").first()).toBeAttached();
    await expect(screen).toHaveCount(1);

    await screen.getByRole("button", { name: "Menu" }).click();
    await expect(menu).toHaveCount(1);
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeVisible();

    await menu.getByRole("menuitem", { name: "Delete" }).click();
    const deleteDialog = activeDialog(page, "Delete expense");
    await expect(deleteDialog).toHaveCount(1);
    await expect(deleteDialog).toBeVisible();
    await waitForStackSettled(page);
    await expect(activeMenu(page)).toHaveCount(0);
    await deleteDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(deleteDialog).toBeHidden();
  });

  test("waits past save toast for navigation completion and survives reload without a test flush", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);
    const menu = activeMenu(page);
    const partyPath = `/party/${partyId}`;
    const settingsPath = `${partyPath}/settings`;
    const detailsPath = `${settingsPath}/details`;

    await harness.navigate(partyPath);
    await screen.getByRole("button", { name: "Menu" }).click();
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await waitForNavigationComplete(page, settingsPath, { heading: "Party Settings" });

    await screen
      .getByRole("link", { name: /Weekend trip Party title, description and icon/ })
      .click();
    await waitForNavigationComplete(page, detailsPath, { heading: "Party details" });

    await screen.getByLabel("Name", { exact: true }).fill("Alpine retreat");
    await screen.getByLabel("Description").fill("Saved before reload");
    await screen.getByRole("button", { name: "Save", exact: true }).click();

    await expectSaveAndNavigationComplete(page, {
      expectedPath: settingsPath,
      toastText: "Party details saved!",
      heading: "Party Settings",
    });

    await harness.goto(settingsPath);
    await waitForNavigationComplete(page, settingsPath, { heading: "Party Settings" });
    await expect(screen.getByRole("link", { name: /Alpine retreat/ })).toBeVisible();

    await screen.getByRole("link", { name: /Alpine retreat/ }).click();
    await waitForNavigationComplete(page, detailsPath, { heading: "Party details" });
    await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("Alpine retreat");
    await expect(screen.getByLabel("Description")).toHaveValue("Saved before reload");
  });

  test("awaits app worker readiness and preserves recalculated balances across reload", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createSettlementPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const party = new PartyPage(page);
    const balancesPath = `/party/${partyId}?tab=balances`;

    await harness.navigate(balancesPath);
    await waitForAppWorkerReady(page);
    await harness.recalculatePartyBalances(partyId);

    await harness.goto(balancesPath);
    await waitForNavigationComplete(page, balancesPath);
    await waitForAppWorkerReady(page);

    await party.expectSettlementActionVisible({
      actionLabel: "Pay",
      fromLabel: `${defaultParticipants.blair.name} (me)`,
      toLabel: defaultParticipants.alex.name,
    });
  });

  test("gallery waits for license text even when the loading heading is visible", async ({
    page,
    harness,
  }) => {
    let release = () => {};

    const response = new Promise<void>((resolve) => {
      release = resolve;
    });

    await page.route("**/THIRD-PARTY-LICENSES.txt", async (route) => {
      await response;
      await route.fulfill({ contentType: "text/plain", body: "Delayed license text" });
    });

    let ready = false;

    const opening = openLicenses(page, harness).then(() => {
      ready = true;
    });

    try {
      const screen = activeScreen(page);
      await expect(screen.getByText("Loading licenses...")).toBeVisible();
      await expect(screen.getByRole("heading", { name: "Third-Party Licenses" })).toBeVisible();
      expect(ready).toBe(false);
    } finally {
      release();
    }

    await opening;
    await expect(activeScreen(page).getByText("Delayed license text")).toBeVisible();
  });
});
