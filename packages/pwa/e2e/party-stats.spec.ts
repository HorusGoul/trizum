import { PartyPage } from "./pages/party.page";
import { activeScreen } from "./harness/activeScreen";
import {
  createCreatorOnlyPartyFixture,
  createExpenseLogFixture,
  createPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.use({
  viewport: { width: 320, height: 540 },
  hasTouch: true,
  locale: "en-US",
  reducedMotion: "reduce",
});

test("ranks payments, recovers from an empty period and preserves the party scroll", async ({
  harness,
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-03-17T12:00:00Z"));
  const fixture = createExpenseLogFixture(32);
  const { alex, blair } = defaultParticipants;

  const { partyId } = await harness.seedJoinedParty({
    fixture: {
      ...fixture,
      expenses: fixture.expenses.map((expense) => ({
        ...expense,
        paidBy: { [alex.id]: 750, [blair.id]: 250 },
      })),
    },
    memberParticipantId: blair.id,
  });

  await harness.navigate(`/party/${partyId}?tab=expenses`);
  const screen = activeScreen(page);
  const panel = new PartyPage(page).expenseLogList;
  await expect
    .poll(() => panel.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBeGreaterThan(320);
  await panel.evaluate((element) => {
    element.scrollTop = 320;
  });
  await expect(panel).toHaveJSProperty("scrollTop", 320);
  await screen.getByRole("button", { name: "Menu" }).tap();
  await page.getByRole("menuitem", { name: /Stats/ }).tap();
  const rows = screen.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(/Alex.*€240\.00.*75%/);
  await expect(rows.last()).toContainText(/Blair.*€80\.00.*25%/);
  const filter = screen.getByRole("button", { name: /Timeframe/ });
  await filter.press("Enter");
  await page.getByRole("option", { name: "Current month" }).press("Enter");
  await expect(screen.getByText("No expenses in this period")).toBeVisible();
  await screen.getByRole("button", { name: "Show all time" }).tap();
  await expect(rows).toHaveCount(2);
  await screen.getByRole("button", { name: "Go Back" }).tap();
  await expect(panel).toHaveJSProperty("scrollTop", 320);
});

test("namesake labels follow the payer when filtering changes the ranking", async ({
  harness,
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-03-17T12:00:00Z"));
  const fixture = createExpenseLogFixture(2);
  const { alex, blair } = defaultParticipants;
  const [older, recent] = fixture.expenses;

  const { partyId } = await harness.seedJoinedParty({
    fixture: {
      ...fixture,
      party: {
        ...fixture.party,
        participants: { ...fixture.party.participants, [blair.id]: { ...blair, name: alex.name } },
      },
      expenses: [
        { ...older, paidBy: { [alex.id]: 2500 } },
        { ...recent, paidAt: "2026-03-10T12:00:00Z", paidBy: { [blair.id]: 1250 } },
      ],
    },
    memberParticipantId: blair.id,
  });

  await harness.navigate(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  const rows = screen.getByRole("listitem");
  await expect(rows.first()).toContainText(/Alex · Option 1.*€25\.00/);
  await expect(rows.last()).toContainText(/Alex · Option 2.*€12\.50/);
  await screen.getByRole("button", { name: /Timeframe/ }).tap();
  await page.getByRole("option", { name: "Current month" }).tap();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(/Alex · Option 2.*€12\.50/);
});

test("the Spanish total fits a three-letter currency on one line", async ({ page, harness }) => {
  const fixture = createExpenseLogFixture(1);
  const { alex, blair } = defaultParticipants;

  const { partyId } = await harness.seedParty({
    ...fixture,
    party: { ...fixture.party, currency: "CHF" },
    expenses: [{ ...fixture.expenses[0], paidBy: { [alex.id]: 7_150_000, [blair.id]: 2675 } }],
  });

  await harness.seedPartyList({
    username: alex.name,
    locale: "es",
    parties: { [partyId]: true },
    participantInParties: { [partyId]: alex.id },
  });
  await harness.goto(`/party/${partyId}/stats`);
  const total = activeScreen(page).getByText("71.526,75 CHF", { exact: true });
  await expect(total).toBeVisible();

  const lines = await total.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);

    return range.getClientRects().length;
  });

  expect(lines).toBe(1);
});

test("Spanish custom range uses the app locale on an English device", async ({ page, harness }) => {
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  const { partyId } = await harness.seedParty(createExpenseLogFixture(1));
  await harness.seedPartyList({
    username: "Alex",
    locale: "es",
    parties: { [partyId]: true },
    participantInParties: { [partyId]: defaultParticipants.alex.id },
  });
  await harness.goto(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  await screen.getByRole("button", { name: /Período/ }).tap();
  await page.getByRole("option", { name: "Rango personalizado" }).tap();
  await screen.getByRole("button", { name: /ene.*2026/ }).tap();
  const calendar = page.getByRole("dialog");
  await calendar.getByText("10", { exact: true }).tap();
  await calendar.getByText("13", { exact: true }).tap();
  await expect(screen.getByRole("button", { name: /10.*13.*ene.*2026/ })).toBeVisible();
});

test("a new party has no ranking or period recovery action", async ({ page, harness }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.alex.id,
  });

  await harness.navigate(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  await expect(screen.getByText("No spending stats yet")).toBeVisible();
  await expect(screen.getByRole("listitem")).toHaveCount(0);
  await expect(screen.getByRole("button", { name: "Show all time" })).toHaveCount(0);
});

test("solo history keeps the full amount and name without awarding first place", async ({
  page,
  harness,
}) => {
  const fixture = createCreatorOnlyPartyFixture();
  const id = defaultParticipants.alex.id;
  const name = "AlexandriaMaríaFernándezRodríguez";

  const { partyId } = await harness.seedJoinedParty({
    fixture: {
      ...fixture,
      party: { ...fixture.party, participants: { [id]: { id, name } } },
      expenses: [
        {
          name: "House",
          paidAt: "2024-01-10T12:00:00Z",
          paidBy: { [id]: 123456789012 },
          shares: { [id]: { type: "divide", value: 1 } },
          photos: [],
        },
      ],
    },
    memberParticipantId: id,
  });

  await harness.navigate(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  const row = screen.getByRole("listitem");
  await expect(row).toContainText(name);
  await expect(row).toContainText("1,234,567,890.12");
  await expect(row).toContainText("100%");
  await expect(row.getByText("#1", { exact: true })).toHaveCount(0);
  await expect(screen.getByText("1 participant")).toBeVisible();
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("past years include archived payers and omit transfer-only years", async ({
  page,
  harness,
}) => {
  await page.clock.setFixedTime(new Date("2026-03-17T12:00:00Z"));
  const fixture = createPartyFixture();
  const { alex, blair } = defaultParticipants;

  const payment = {
    name: "Rental",
    paidAt: "2024-07-12T12:00:00Z",
    paidBy: { [alex.id]: 6000 },
    shares: { [blair.id]: { type: "divide" as const, value: 1 } },
    photos: [],
  };

  const { partyId } = await harness.seedJoinedParty({
    fixture: {
      ...fixture,
      party: {
        ...fixture.party,
        participants: { [alex.id]: { ...alex, isArchived: true }, [blair.id]: blair },
      },
      expenses: [
        payment,
        { ...payment, name: "Transfer", paidAt: "2025-02-13T12:00:00Z", isTransfer: true },
      ],
    },
    memberParticipantId: blair.id,
  });

  await harness.navigate(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  await expect(screen.getByText("1 expense", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: /Timeframe/ }).tap();
  const year = page.getByRole("option", { name: "2024" });
  await expect(year).toBeVisible();
  await expect(page.getByRole("option", { name: "2025" })).toHaveCount(0);
  await year.tap();
  await expect(screen.getByRole("listitem")).toContainText(/Alex.*Archived.*€60\.00.*100%/);
});

test("large payments keep the podium and expose one exact ranking entry per person", async ({
  page,
  harness,
}) => {
  const fixture = createExpenseLogFixture(1);
  const { alex, blair, casey } = defaultParticipants;

  const { partyId } = await harness.seedJoinedParty({
    fixture: {
      ...fixture,
      expenses: fixture.expenses.map((expense) => ({
        ...expense,
        paidBy: {
          [alex.id]: 39_841_200_000_075,
          [blair.id]: 25_912_800_000_075,
          [casey.id]: 13_083_500_000_075,
        },
      })),
    },
    memberParticipantId: alex.id,
  });

  await harness.navigate(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  await expect(screen.getByText("€398B", { exact: true })).toBeVisible();
  await expect(screen.getByText("€259B", { exact: true })).toBeVisible();
  await expect(screen.getByText("€131B", { exact: true })).toBeVisible();
  const ranking = screen.getByRole("listitem");
  await expect(ranking).toHaveCount(3);
  await expect(screen.getByText("Alex", { exact: true })).toHaveCount(1);
  const amount = ranking.first().getByRole("button", { name: /€398,412,000,000\.75/ });
  await amount.tap();
  await expect(page.getByRole("dialog", { name: "Alex" })).toContainText("€398,412,000,000.75");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Wrapped opens from above the spending summary when enabled", async ({ page, harness }) => {
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
  await page.route("**/api/flags", (route) =>
    route.fulfill({ json: { userId: null, flags: { wrapped2026: { value: true } } } }),
  );

  const { partyId } = await harness.seedJoinedParty({
    fixture: createExpenseLogFixture(2),
    memberParticipantId: defaultParticipants.alex.id,
  });

  await harness.navigate(`/party/${partyId}/stats`);
  const screen = activeScreen(page);
  const wrapped = screen.getByRole("link", { name: /Wrapped/ });
  await expect(wrapped).toHaveAttribute("href", `/party/${partyId}/wrapped/2026`);
  await expect(wrapped).toBeInViewport();
  const summary = screen.getByRole("heading", { name: "Total spent" });
  const bottom = await wrapped.evaluate((element) => element.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(
    await summary.evaluate((element) => element.getBoundingClientRect().top),
  );
});
