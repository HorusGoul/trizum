import {
  activeDialog,
  activeMenu,
  activeScreen,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { PartyPage } from "./pages/party.page";

for (const transferKind of [
  "settlement",
  undefined,
  "cross-group-in",
  "cross-group-out",
] as const) {
  test(`cannot edit a ${transferKind ?? "legacy transfer"} as a shared expense`, async ({
    harness,
    page,
  }) => {
    const name = "Blair paid Alex";
    const screen = activeScreen(page);
    const menu = activeMenu(page);

    const { partyId } = await harness.seedJoinedParty({
      fixture: {
        ...createPartyFixture(),
        expenses: [
          {
            name,
            paidAt: "2026-02-15T12:00:00.000Z",
            paidBy: { [defaultParticipants.blair.id]: 3000 },
            shares: { [defaultParticipants.alex.id]: { type: "exact", value: 3000 } },
            photos: [],
            isTransfer: true,
            transferKind,
          },
        ],
      },
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.gotoParty(partyId, "expenses");
    const party = new PartyPage(page);
    await screen.getByRole("button", { name: `Expense actions ${name}` }).press("Enter");
    await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^(Edit|Duplicate)$/ })).toHaveCount(0);

    if (transferKind === "cross-group-in" || transferKind === "cross-group-out") {
      await menu.getByRole("menuitem", { name: "Delete" }).click();
      const dialog = activeDialog(page, "Delete from this party");
      await expect(dialog).toContainText(name);
      await expect(dialog).toContainText("The other party won’t change.");
      const cancel = dialog.getByRole("button", { name: "Cancel" });
      await expect(cancel).toBeFocused();
      await cancel.click();
      await expect(dialog).toBeHidden();
    } else {
      await page.keyboard.press("Escape");
    }

    await party.openExpenseInLog(name);
    const detail = new ExpenseDetailPage(page);
    await waitForNavigationComplete(
      page,
      new RegExp(`/party/${partyId}/expense/[^/?#]+(?:\\?.*)?$`),
      { ready: detail.heading(name) },
    );
    const detailPath = new URL(page.url()).pathname;

    await detail.menuButton.click();
    await expect(detail.deleteMenuItem).toBeVisible();
    await expect(detail.editMenuItem).toHaveCount(0);

    await harness.goto(`${detailPath}/edit`);
    await waitForNavigationComplete(page, detailPath, { ready: detail.heading(name) });
  });
}

test("an edit link for a missing expense offers Timeline recovery", async ({ harness, page }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const path = `/party/${partyId}/expense/deleted-expense`;
  const editPath = `${path}/edit`;
  await page.goto(`${editPath}?__internal_offline_only=true`, { waitUntil: "commit" });
  await expect(waitForNavigationComplete(page, editPath, { timeout: 2500 })).rejects.toThrow(
    /unexpectedURL/,
  );
  await waitForNavigationComplete(page, path, { heading: "Expense not found" });
  await expect(activeScreen(page).getByRole("link", { name: "Timeline" })).toBeVisible();
});
