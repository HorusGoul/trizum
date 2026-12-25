import {
  activeScreen,
  waitForAppWorkerReady,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { ExpenseEditorPage } from "./pages/expense-editor.page";
import { PartyPage } from "./pages/party.page";

test.describe("Active-screen test framework", () => {
  test("limits duplicate controls to the active screen", async ({ harness, page }) => {
    await page.setViewportSize({ width: 360, height: 640 });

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
});
