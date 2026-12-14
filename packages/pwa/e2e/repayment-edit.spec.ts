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
    await new PartyPage(page).openExpenseInLog(name);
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
