import { activeScreen } from "./harness/activeScreen";
import { PartyPage } from "./pages/party.page";
import {
  createExpenseLogFixture,
  createImbalancedPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.use({
  viewport: { width: 412, height: 915 },
  hasTouch: true,
  isMobile: true,
});

test("activates a tab panel when scrolling settles just before its snap point", async ({
  harness,
  page,
}) => {
  const party = await harness.seedJoinedParty({
    fixture: createImbalancedPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoParty(party.partyId);

  const horizontalScroller = page.getByRole("tabpanel").locator("..");
  const balancesPanel = horizontalScroller.locator(":scope > div").nth(1);
  await expect(balancesPanel).toHaveAttribute("inert", "");

  const scrollProgress = await horizontalScroller.evaluate((element) => {
    // SAFETY: The locator selects the horizontal div scroller; this callback reads its metrics and changes its scroll styles.
    const scroller = element as HTMLDivElement;
    const maximum = scroller.scrollWidth - scroller.clientWidth;

    scroller.style.scrollSnapType = "none";
    scroller.scrollLeft = maximum - 1;
    scroller.dispatchEvent(new Event("scroll"));

    return scroller.scrollLeft / maximum;
  });

  expect(scrollProgress).toBeGreaterThan(0.99);
  expect(scrollProgress).toBeLessThan(1);
  await expect(page.getByRole("tab", { name: "Balances" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(balancesPanel).not.toHaveAttribute("inert", "");
});

test("keeps the tabs in reach and reveals the last expense above the add action", async ({
  harness,
  page,
}) => {
  const fixture = createExpenseLogFixture(24);

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await page.setViewportSize({ width: 320, height: 640 });
  await harness.navigate(`/party/${partyId}?tab=expenses`);
  const party = new PartyPage(page);
  const list = party.expenseLogList;
  const add = party.addExpenseFab;
  const tabs = activeScreen(page).getByRole("tablist");
  await expect(add).toBeInViewport({ ratio: 1 });
  await expect(list.getByText("Paid by Alex").first()).toBeVisible();
  const bar = await tabs.boundingBox();
  const action = await add.boundingBox();
  expect(bar!.y).toBeGreaterThan(500);
  expect(action!.y + action!.height).toBeLessThan(bar!.y);

  const canPressAdd = () =>
    add.evaluate((button) => {
      const rect = button.getBoundingClientRect();

      return button.contains(
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
      );
    });

  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(canPressAdd).toBe(false);
  await expect.poll(async () => (await tabs.boundingBox())!.y).toBe(bar!.y);
  const last = party.expenseRow(fixture.expenses[0]!.name);
  await expect(last).toBeInViewport({ ratio: 1 });
  await list.evaluate((element) => {
    element.scrollTop -= 14;
  });
  await expect.poll(canPressAdd).toBe(true);
  await expect.poll(async () => (await add.boundingBox())!.height).toBe(action!.height);
  const row = await last.boundingBox();
  expect(row!.y + row!.height).toBeLessThan(action!.y);
});

test("supports keyboard selection and retains each tab's scroll position with reduced motion", async ({
  harness,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 375, height: 580 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createExpenseLogFixture(32),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}?tab=balances`);
  const party = new PartyPage(page);
  const screen = activeScreen(page);
  const expenses = screen.getByRole("tab", { name: "Expenses" });
  const balances = screen.getByRole("tabpanel", { name: "Balances" });
  const sort = screen.getByRole("button", { name: "Sort balances" });
  await expect(sort).toBeVisible();
  await expect(party.addExpenseFab).not.toBeInViewport();
  await expect(party.balanceGuidanceHeading).toBeVisible();
  await balances.evaluate((element) => {
    element.scrollTop = 90;
  });
  await party.balancesTab.press("ArrowLeft");
  await expect(page).toHaveURL(/tab=expenses/);
  await expect(sort).toHaveCount(0);
  await party.expenseLogList.evaluate((element) => {
    element.scrollTop = 320;
  });
  await expenses.press("ArrowRight");
  await expect(page).toHaveURL(/tab=balances/);
  await expect(balances).toBeInViewport({ ratio: 1 });
  await expect.poll(() => balances.evaluate((element) => element.scrollTop)).toBe(90);
  await party.balancesTab.press("ArrowLeft");
  await expect(page).toHaveURL(/tab=expenses/);
  await expect.poll(() => party.expenseLogList.evaluate((element) => element.scrollTop)).toBe(320);
});
