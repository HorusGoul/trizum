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
    await page.getByRole("button", { name: `Expense actions ${name}` }).press("Enter");
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /^(Edit|Duplicate)$/ })).toHaveCount(0);

    if (transferKind === "cross-group-in" || transferKind === "cross-group-out") {
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const dialog = page.getByRole("dialog", { name: "Delete from this party" });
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
    await expect(detail.heading(name)).toBeVisible();
    const detailPath = new URL(page.url()).pathname;

    await detail.menuButton.click();
    await expect(detail.deleteMenuItem).toBeVisible();
    await expect(detail.editMenuItem).toHaveCount(0);

    await harness.goto(`${detailPath}/edit`);
    await expect(page).toHaveURL((url) => url.pathname === detailPath);
    await expect(detail.heading(name)).toBeVisible();
  });
}

test("an edit link for a missing expense offers Timeline recovery", async ({ harness, page }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const path = `/party/${partyId}/expense/deleted-expense`;
  await harness.goto(`${path}/edit`);
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(page.getByRole("heading", { name: "Expense not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Timeline" })).toBeVisible();
});
