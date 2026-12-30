import { activeDialog, activeScreen } from "./harness/activeScreen";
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

test("resizes the header with a partial swipe and reverses before a tab change", async ({
  harness,
  page,
}) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createImbalancedPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}?tab=expenses`);
  const screen = activeScreen(page);
  const pager = screen.getByRole("tabpanel", { name: "Expenses" }).locator("..");
  const title = screen.getByRole("heading", { level: 1 });
  const menu = screen.getByRole("button", { name: "Menu", exact: true });
  const sort = screen.getByRole("button", { name: "Sort balances" });
  await expect(title).toBeVisible();

  const link = title.getByRole("link");

  const labelLeft = () =>
    link.evaluate((element) => element.firstElementChild!.getBoundingClientRect().left);

  const fullTitle = (await title.boundingBox())!;
  const start = await labelLeft();
  expect(start).toBeCloseTo(fullTitle.x + 16, 0);
  const anchor = (await menu.boundingBox())!;
  const controls = menu.locator("..");

  for (const fraction of [0.4, 0.2, 0]) {
    await pager.evaluate((element, progress) => {
      element.style.scrollSnapType = "none";
      element.scrollLeft = element.clientWidth * progress;
    }, fraction);
    // The link follows the glass edge while the text stays anchored on the left.
    const rightEdge = fullTitle.x + fullTitle.width - anchor.width * fraction;

    const edge = () =>
      title.evaluate((heading, x) => {
        const box = heading.getBoundingClientRect();
        const y = box.top + box.height / 2;

        return [x - 2, x + 2].map((point) => heading.contains(document.elementFromPoint(point, y)));
      }, rightEdge);

    await expect.poll(edge).toEqual([true, false]);
    // Both panes should resize with their controls so the glass edges remain visible.
    await expect
      .poll(async () => (await title.boundingBox())!.width)
      .toBeCloseTo(rightEdge - fullTitle.x, 0);
    await expect
      .poll(async () => (await controls.boundingBox())!.width)
      .toBeCloseTo(anchor.width * (1 + fraction), 0);
    await expect
      .poll(async () => (await link.boundingBox())!.width)
      .toBeCloseTo(rightEdge - fullTitle.x, 0);
    expect(await labelLeft()).toBeCloseTo(start, 0);
    expect(await menu.boundingBox()).toEqual(anchor);
    await expect(sort).toHaveCount(0);
  }

  await pager.evaluate((element) => {
    element.style.scrollSnapType = "";
  });
  const tab = screen.getByRole("tab", { name: "Balances" });
  const target = (await tab.boundingBox())!;
  const label = tab.getByText("Balances");
  const labelWidth = (await label.boundingBox())!.width;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await label.boundingBox())!.width).toBeLessThan(labelWidth);
  expect(await tab.boundingBox()).toEqual(target);
  await page.mouse.up();
  await expect.poll(async () => (await label.boundingBox())!.width).toBe(labelWidth);
  await expect(sort).toBeVisible();
  await expect
    .poll(async () => (await link.boundingBox())!.width)
    .toBeCloseTo(fullTitle.width - anchor.width, 0);
  expect(await labelLeft()).toBeCloseTo(start, 0);
  expect(await menu.boundingBox()).toEqual(anchor);
  // The selected tab still responds to a press without changing selection.
  await page.mouse.down();
  await expect.poll(async () => (await label.boundingBox())!.width).toBeLessThan(labelWidth);
  await expect(tab).toHaveAttribute("aria-selected", "true");
  expect(await tab.boundingBox()).toEqual(target);
  await page.mouse.up();
  await sort.tap();
  await expect(
    activeDialog(page, "Sort balances").getByRole("option", { name: /Highest First/ }),
  ).toBeVisible();
});

test("a truncated party title opens settings and Back restores the selected tab", async ({
  harness,
  page,
}) => {
  const fixture = createImbalancedPartyFixture();
  fixture.party.symbol = "🧑🏽‍🚀";
  fixture.party.name = "🏄🏽‍♀️ Weekend trip to the lake with friends and family";

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await page.setViewportSize({ width: 320, height: 640 });
  await harness.navigate(`/party/${partyId}?tab=expenses`);
  const screen = activeScreen(page);
  const name = `${fixture.party.symbol} ${fixture.party.name}`;
  const link = screen.getByRole("heading", { name }).getByRole("link", { name, exact: true });

  for (const tab of ["Expenses", "Balances"]) {
    const target = screen.getByRole("tab", { name: tab });

    if (tab === "Balances") await target.tap();
    await expect(link).toHaveAccessibleDescription("Party Settings");
    const label = link.getByText(name, { exact: true });
    await expect(label).toHaveCSS("text-overflow", "ellipsis");
    await expect(label).toHaveCSS("white-space", "nowrap");
    expect(await label.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);

    const bounds = await label.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      const clip = element.getBoundingClientRect();

      return { above: text.top - clip.top, below: clip.bottom - text.bottom };
    });

    expect(bounds.above).toBeGreaterThan(0);
    expect(bounds.below).toBeGreaterThan(0);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    if (tab === "Expenses") await link.tap();
    else await link.press("Enter");
    await expect(screen.getByRole("heading", { name: "Party Settings" })).toBeVisible();
    await screen.getByRole("button", { name: "Go Back" }).tap();
    await expect(target).toHaveAttribute("aria-selected", "true");
  }
});

test("keeps the tabs in reach and reveals the last expense above the add action", async ({
  harness,
  page,
}) => {
  // Motion captures requestAnimationFrame when the app loads.
  await page.clock.install();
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
  // The tabs hug their labels, while the add action keeps its own edge inset.
  expect(bar!.width).toBeLessThan(240);
  expect(bar!.x + bar!.width / 2).toBeCloseTo(160, 0);
  expect(action!.x + action!.width).toBeCloseTo(320 - 16, 0);
  expect(bar!.y).toBeGreaterThan(500);
  expect(bar!.y - (action!.y + action!.height)).toBeCloseTo(18, 0);

  const targets = await tabs
    .getByRole("tab")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));

  expect(targets[0]).toBeGreaterThanOrEqual(48);
  expect(targets[1]).toBeCloseTo(targets[0]!, 0);

  // Keep the gaps below the release delay even on a busy runner. Wait for
  // native scroll delivery, then advance two frames for Motion to paint.
  async function sampleHeights(positions: number[]) {
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
    const samples = [];

    for (const top of positions) {
      await list.evaluate(
        (element, top) =>
          new Promise<void>((resolve) => {
            element.addEventListener("scroll", () => resolve(), { once: true });
            element.scrollTop = top;
          }),
        top,
      );
      await page.clock.runFor(32);
      samples.push((await add.boundingBox())!.height);
    }

    await page.clock.resume();

    return samples;
  }

  const heights = await sampleHeights([12, 28, 12, 0]);

  expect(heights[0]).toBeLessThan(action!.height);
  expect(heights[1]).toBeLessThan(heights[0]!);
  expect(heights[1]).toBeGreaterThan(action!.height / 2);
  expect(heights[2]).toBeCloseTo(heights[0]!, 1);
  expect(heights[3]).toBeCloseTo(action!.height, 1);

  // Settle hidden close to the top, then reveal over the short distance left.
  await list.evaluate((element) => {
    element.scrollTop = 24;
  });
  await expect.poll(async () => (await add.boundingBox())!.height).toBeLessThan(12);
  const [halfway] = await sampleHeights([12]);
  expect(halfway).toBeGreaterThan(action!.height / 2);
  expect(halfway).toBeLessThan(action!.height);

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
  await sort.tap({ trial: true });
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

test("returning to my view retires the banner and reclaims its space", async ({
  harness,
  page,
}) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createExpenseLogFixture(12),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}?tab=expenses`);
  const first = new PartyPage(page).expenseLogList.getByRole("link").first();
  await expect(first).toBeVisible();
  const originalTop = (await first.boundingBox())!.y;
  const header = activeScreen(page).getByRole("banner");
  const originalHeight = (await header.boundingBox())!.height;
  await activeScreen(page).getByRole("button", { name: "Menu", exact: true }).tap();
  await page.getByRole("menuitem", { name: /Viewing as Blair/ }).tap();
  await activeScreen(page).getByText("Alex", { exact: true }).tap();
  await activeScreen(page)
    .getByRole("button", { name: /View as Alex/ })
    .tap();

  const screen = activeScreen(page);
  const back = screen.getByRole("button", { name: "Back to Blair" });
  await expect(back).toBeVisible();
  await expect(first).toBeVisible();
  const extraHeight = (await header.boundingBox())!.height - originalHeight;
  expect(extraHeight).toBeGreaterThan(0);
  await expect.poll(async () => (await first.boundingBox())!.y).toBe(originalTop + extraHeight);

  // Sample during the exit, before waiting for Playwright's next action.
  const exit = await back.evaluate(async (button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error("Missing return button");
    button.click();
    await new Promise(requestAnimationFrame);

    return {
      retiring: button.closest("[inert]") !== null,
      perspective: button.closest("header")?.textContent,
    };
  });

  expect(exit.retiring).toBe(true);
  expect(exit.perspective).toContain("Viewing as Alex");
  await expect(screen.getByText("Back to Blair")).toHaveCount(0);
  await expect.poll(async () => (await first.boundingBox())!.y).toBe(originalTop);
  await expect(screen.getByText("Total / My impact").first()).toBeVisible();
});
