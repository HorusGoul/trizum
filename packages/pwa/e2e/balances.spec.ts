import { enterCalculatorValue } from "./harness/calculator";
import { ExpensePage } from "./pages/expense.page";
import { activeDialog, activeScreen } from "./harness/activeScreen";
import {
  createPartyFixture,
  createSettlementPartyFixture,
  createDebtTransferDestinationFixture,
  defaultParticipants,
  debtTransferJourney,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { TransferDebtPage } from "./pages/transfer-debt.page";

test.use({ viewport: { width: 360, height: 640 }, reducedMotion: "reduce" });

test("replays a fixed settlement example without changing the party", async ({ page, harness }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}?tab=balances`);
  const screen = activeScreen(page);
  const summary = screen.getByRole("button", { name: /You owe 30,00/ });
  const breakdown = screen.getByRole("button", { name: "Why this amount?" });
  await expect(breakdown).toBeVisible();
  await summary.click();
  await expect(breakdown).toBeHidden();
  await expect(screen.getByTestId("balance-action-card")).toHaveCount(0);
  await harness.goto(`/party/${partyId}?tab=balances`);
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  await summary.click();
  await expect(breakdown).toBeVisible();
  await screen.getByRole("button", { name: /Why Alex/ }).click();
  const dialog = activeDialog(page);
  await dialog.getByRole("button", { name: "How settling works" }).click();
  await expect(dialog.getByText(/^In this example, four friends/)).toBeVisible();
  await expect(dialog).not.toContainText(/Alex|Maya|Sofia|Leo/);
  await expect(dialog.getByText(/Nothing changes in your party/)).toBeVisible();
  await dialog.getByRole("button", { name: "Start example" }).click();
  await expect(dialog.getByText("Lodging", { exact: true })).toBeVisible();
  const next = dialog.getByRole("button", { name: "Next" });
  await next.click();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog.getByText("What did Alex share?")).toBeVisible();

  for (let step = 0; step < 3; step++) await next.click();

  for (const amount of [80, 10, 60]) {
    await dialog.getByRole("button", { name: new RegExp(`Match ${amount},00`) }).click();
  }

  await expect(dialog.getByText(/^0,00\sUS\$$/)).toHaveCount(4);
  await dialog.getByRole("button", { name: "Replay example" }).click();
  await dialog.getByRole("button", { name: "Skip" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(screen.getByRole("button", { name: /Pay 30,00/ })).toBeVisible();
});

test("selects one of two debts before opening the existing transfer flow", async ({
  page,
  harness,
}) => {
  const { blair, casey } = defaultParticipants;
  const fixture = createSettlementPartyFixture();

  const origin = {
    ...fixture,
    expenses: [
      ...fixture.expenses,
      {
        ...fixture.expenses[0],
        name: "Taxi",
        paidBy: { [casey.id]: 1000 },
        shares: { [blair.id]: { type: "divide" as const, value: 1 } },
      },
    ],
  };

  const [source, destination] = await harness.seedParties([
    origin,
    createDebtTransferDestinationFixture(),
  ]);

  await harness.seedPartyList({
    username: "Harness User",
    phone: "",
    parties: { [source.partyId]: true, [destination.partyId]: true },
    participantInParties: {
      [source.partyId]: blair.id,
      [destination.partyId]: debtTransferJourney.destinationMemberParticipant.id,
    },
  });
  await harness.navigate(`/party/${source.partyId}?tab=balances`);
  await activeScreen(page).getByRole("button", { name: "Transfer to another party" }).click();
  const sheet = activeDialog(page);
  await expect(sheet.getByRole("button", { name: "Continue" })).toBeDisabled();
  await sheet.getByText(casey.name, { exact: true }).click();
  await sheet.getByRole("button", { name: /Continue with 10,00/ }).click();
  const transfer = new TransferDebtPage(page);
  await transfer.expectLoaded();
  await transfer.expectSearchParams({ fromId: blair.id, toId: casey.id, amount: "1000" });
});

test("a partial payment counts even when the new plan changes the recipient", async ({
  page,
  harness,
}) => {
  const fixture = createPartyFixture();
  const names = ["Alex", "Maya", "Leo", "Sofia"];

  function bill(name: string, payer: string, amount: number, sharedBy: string[]) {
    return {
      name,
      paidAt: "2026-02-14T18:30:00.000Z",
      paidBy: { [payer]: amount },
      shares: Object.fromEntries(
        sharedBy.map((person) => [person, { type: "divide" as const, value: 1 }]),
      ),
      photos: [],
    };
  }

  const { partyId } = await harness.seedJoinedParty({
    memberParticipantId: "Alex",
    fixture: {
      ...fixture,
      party: {
        ...fixture.party,
        participants: Object.fromEntries(names.map((id) => [id, { id, name: id }])),
      },
      expenses: [
        bill("Lodging", "Sofia", 18000, ["Sofia", "Maya", "Leo"]),
        bill("Dinner", "Leo", 12000, names),
        bill("Taxi", "Maya", 4000, ["Alex", "Maya"]),
        bill("Concert", "Leo", 6000, ["Alex", "Leo"]),
      ],
    },
  });

  await harness.navigate(`/party/${partyId}?tab=balances`);
  const screen = activeScreen(page);
  const otherPayment = screen.getByRole("button", { name: /Maya → Sofia.*Why this payment/ });
  await expect(otherPayment).toHaveAttribute("aria-haspopup", "dialog");
  await expect(otherPayment).toContainText("10,00");
  const personal = screen.getByTestId("balance-action-card").filter({ hasText: "To Sofia" });
  await personal.getByRole("button", { name: /Pay 80,00/ }).click();
  await enterCalculatorValue(screen.getByRole("textbox", { name: /Amount to pay/ }), "20");
  await screen.getByRole("button", { name: "60,00 € left of 80,00 €" }).click();
  await expect(screen.getByText(/next payment may be with someone else/)).toBeVisible();
  await screen.getByRole("button", { name: "Record 20,00 €" }).click();
  await new ExpensePage(page).expectLoaded("Partial payment to Sofia");
  await page.goBack();
  await harness.recalculatePartyBalances(partyId);
  await expect(screen.getByRole("heading", { name: /You owe 60,00/ })).toBeVisible();
  await expect(
    screen.getByTestId("balance-action-card").filter({ hasText: "To Leo" }),
  ).toContainText("Pay 60,00");
  await screen.getByRole("button", { name: "Why this amount?" }).click();
  await expect(activeDialog(page)).toContainText("+20,00");
});
