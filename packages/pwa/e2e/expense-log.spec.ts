import { activeDialog, activeMenu, activeScreen, activeToast } from "./harness/activeScreen";
import { enterCalculatorValue } from "./harness/calculator";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { ExpenseEditorPage } from "./pages/expense-editor.page";
import { PartyPage } from "./pages/party.page";
import {
  createCreatorOnlyPartyFixture,
  createImbalancedPartyFixture,
  createExpenseLogFixture,
  createExpenseLogTitle,
  defaultParticipants,
  expenseEntryJourney,
  expenseLogJourney,
} from "./harness/scenarios";
import type { Locator } from "@playwright/test";
import { expect, test } from "./harness/trizum.fixture";

async function expectGalleryBackdrop(overlay: Locator, state: "dimmed" | "clear") {
  // The backdrop dim level is the behaviour under test: it must clear while the gallery is dragged away and return afterwards.
  // oxlint-disable-next-line trizum-e2e/no-decorative-css-assertions
  await expect(overlay).toHaveCSS(
    "background-color",
    state === "dimmed" ? "rgba(0, 0, 0, 0.25)" : "rgba(0, 0, 0, 0)",
  );
}

async function expectActionVisibility(actions: Locator, state: "hidden" | "shown") {
  // The button stays focusable when transparent, so toBeVisible() cannot detect its reveal.
  // oxlint-disable-next-line trizum-e2e/no-decorative-css-assertions
  await expect(actions).toHaveCSS("opacity", state === "shown" ? "1" : "0");
}

async function holdExpense(party: PartyPage, title: string) {
  const card = party.expenseRow(title);
  const touch = { pointerType: "touch", pointerId: 1, isPrimary: true, button: 0 };
  await card.dispatchEvent("pointerdown", { ...touch, buttons: 1 });
  const sheet = party.page.getByRole("dialog", { name: title });
  await expect(sheet).toBeVisible();
  await party.page.dispatchEvent("body", "pointerup", { ...touch, buttons: 0 });

  return sheet;
}

function formatAmountText(amount: number) {
  return amount.toFixed(2);
}

async function scrollUpToRevealAdd(list: Locator, target: number) {
  await expect
    .poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(1300);

  // scrollTop changes immediately. Wait for the list to receive each direction
  // so WebKit cannot combine both moves into one downward scroll that hides Add.
  await list.evaluate(async (element, target) => {
    for (const top of [1300, target]) {
      await new Promise<void>((resolve) => {
        element.addEventListener("scroll", () => resolve(), { once: true });
        element.scrollTo(0, top);
      });
    }
  }, target);
}

async function addExpenseForOtherParticipants(party: PartyPage, editor: ExpenseEditorPage) {
  const { page } = party;
  await party.openAddExpense();
  await editor.expectLoaded();
  await editor.fillTitle("Alex for Casey");
  await editor.fillAmount(32);
  await activeScreen(page)
    .getByRole("button", { name: /Paid by$/ })
    .click();
  await page.getByRole("option", { name: "Alex" }).click();
  await editor.setParticipantIncluded("Casey", true);
  await editor.save();
}

test.describe("Expense log", () => {
  test("empty party shortcuts return to the log on Back and cancel", async ({ harness, page }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(0),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.goto(`/party/${partyId}?tab=expenses`);
    const screen = activeScreen(page);
    const invite = screen.getByRole("button", { name: /Invite friends/ });
    const party = new PartyPage(page);
    await expect(party.addExpenseFab).toHaveCount(1);
    await expect(party.addExpenseFab).toHaveText("Add an expense");
    await invite.press("Enter");
    const dialog = activeDialog(page, "Share party");
    await expect(dialog.getByRole("button", { name: "Copy party link" })).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(invite).toBeVisible();
    await screen.getByRole("link", { name: /Party settings Edit names/ }).click();
    await expect(screen.getByRole("heading", { name: "Party Settings" })).toBeVisible();
    await page.goBack();
    await expect(invite).toBeVisible();
    await party.openAddExpense();
    const editor = new ExpenseEditorPage(page);
    await editor.expectLoaded();
    await editor.goBack();
    await expect(invite).toBeVisible();
  });

  test("a solo participant can keep logging expenses without adding anyone", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createCreatorOnlyPartyFixture(),
      memberParticipantId: defaultParticipants.alex.id,
    });

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const solo = activeScreen(page).getByRole("heading", { name: "You’re the only participant" });
    await expect(solo).toBeVisible();

    for (const title of ["Breakfast", "Train ticket"]) {
      await party.openAddExpense();
      await editor.expectLoaded();
      await expect(editor.participantCheckbox("Alex")).toBeChecked();
      await editor.fillTitle(title);
      await editor.fillAmount(12);
      await editor.save();
      await party.expectExpenseInLog(title, "12.00");
      await expect(solo).toHaveCount(0);
    }

    await expect(party.expenseLogList.getByRole("link")).toHaveCount(2);
  });

  test("a first expense hidden by Personal mode still clears the shortcuts", async ({
    harness,
    page,
  }) => {
    const fixture = createExpenseLogFixture(0);
    const { blair } = defaultParticipants;
    Object.assign(fixture.party.participants[blair.id], { personalMode: true });
    const { partyId } = await harness.seedJoinedParty({ fixture, memberParticipantId: blair.id });
    await harness.navigate(`/party/${partyId}?tab=expenses`);
    const party = new PartyPage(page);
    await addExpenseForOtherParticipants(party, new ExpenseEditorPage(page));
    await expect(page.getByRole("button", { name: "Open expense" })).toBeVisible();
    await expect(party.expenseRow("Alex for Casey")).toHaveCount(0);
    await expect(activeScreen(page).getByText("No expenses yet")).toHaveCount(0);
    await expect(party.addExpenseFab).toHaveText("");
  });

  test("keyboard Save closes the calculator and submits Add and Edit once", async ({
    harness,
    page,
  }) => {
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const detail = new ExpenseDetailPage(page);

    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(0),
      memberParticipantId: defaultParticipants.blair.id,
    });

    async function saveFromCalculator(amount: string) {
      await editor.amountField.click();
      await expect(page.getByRole("application", { name: "Calculator" })).toBeVisible();
      await page.keyboard.type(amount);
      await editor.saveButton.focus();
      await expect(page).toHaveURL(/calculator=amount/);
      await page.keyboard.press("Enter");
    }

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await party.openAddExpense();
    await editor.expectLoaded();
    await editor.fillTitle("Museum");
    await editor.setParticipantIncluded("Blair", true);
    await editor.setParticipantIncluded("Casey", true);
    await saveFromCalculator("24");
    await party.expectLoaded(partyId, "Weekend trip");
    await party.expectExpenseInLog("Museum", "24.00");
    await expect(party.addExpenseFab).toHaveText("");
    await expect(activeScreen(page).getByText("Invite friends")).toHaveCount(0);
    await expect(party.expenseLogList.getByRole("link")).toHaveCount(1);
    await party.openExpenseInLog("Museum");
    await detail.openEdit();
    await editor.expectEditLoaded(partyId, "Museum");
    await saveFromCalculator("31");
    await detail.expectLoaded(partyId, "Museum", "31.00");
    await detail.goBack();
    await party.expectLoaded(partyId, "Weekend trip");
    await party.expectExpenseInLog("Museum", "31.00");
    await expect(party.expenseLogList.getByRole("link")).toHaveCount(1);
  });

  test("changing currency from the log returns to the log on save", async ({ harness, page }) => {
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);

    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await party.openAddExpense();
    await editor.expectLoaded();
    await editor.fillTitle("Lunch abroad");
    await editor.fillAmount(40);
    await editor.setParticipantIncluded("Casey", true);
    await activeScreen(page)
      .getByRole("button", { name: /Currency$/ })
      .click();
    await page.getByRole("option", { name: /^USD/ }).click();
    await enterCalculatorValue(page.getByLabel("Exchange rate (EUR/USD)", { exact: true }), "0.75");
    await editor.save();
    await party.expectLoaded(partyId, "Weekend trip");
    await party.expectExpenseInLog("Lunch abroad", "30.00");
  });

  test("Personal mode offers a hidden expense without scrolling when the filter changes", async ({
    harness,
    page,
  }) => {
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const detail = new ExpenseDetailPage(page);

    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(60),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const scrollTop = () => party.expenseLogList.evaluate((list) => list.scrollTop);

    async function togglePersonalMode() {
      await activeScreen(page).getByRole("button", { name: "Menu", exact: true }).click();
      await activeMenu(page)
        .getByRole("menuitem", { name: /Personal mode/ })
        .click();
      await expect(activeMenu(page)).toBeHidden();
    }

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await party.expectLoaded(partyId, "Weekend trip");
    await togglePersonalMode();
    await scrollUpToRevealAdd(party.expenseLogList, 440);
    await expect.poll(scrollTop).toBe(440);
    await addExpenseForOtherParticipants(party, editor);
    await party.expectLoaded(partyId, "Weekend trip");
    await expect.poll(scrollTop).toBe(440);
    await page.getByRole("button", { name: "Open expense" }).click();
    await expect(detail.heading("Alex for Casey")).toBeVisible();
    await detail.goBack();
    await party.expectLoaded(partyId, "Weekend trip");
    await expect(party.expenseRow("Alex for Casey")).toHaveCount(0);
    await togglePersonalMode();
    await party.expectExpenseInLog("Alex for Casey", "32.00");
    await expect.poll(scrollTop).toBe(440);
  });

  test("a second save clears the previous hidden expense action", async ({ harness, page }) => {
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const fixture = createExpenseLogFixture(1);
    const { blair } = defaultParticipants;
    Object.assign(fixture.party.participants[blair.id], { personalMode: true });

    const { partyId } = await harness.seedJoinedParty({
      fixture,
      memberParticipantId: blair.id,
    });

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await addExpenseForOtherParticipants(party, editor);
    await party.expectLoaded(partyId, "Weekend trip");
    const open = page.getByRole("button", { name: "Open expense" });
    await expect(open).toBeVisible();

    await party.openAddExpense();
    await editor.expectLoaded();
    await editor.fillTitle("Blair's breakfast");
    await editor.fillAmount(12);
    await editor.setParticipantIncluded("Casey", true);
    // Both saves must share a live confirmation to exercise the action replacement.
    await expect(open).toBeVisible();
    await editor.save();
    await party.expectLoaded(partyId, "Weekend trip");
    await party.expectExpenseInLog("Blair's breakfast", "12.00");
    await expect(open).toHaveCount(0);
    await expect(activeToast(page, "Expense added")).toBeVisible();
  });

  test("keeps same-day virtualized rows contiguous as content and viewport sizes change", async ({
    harness,
    page,
  }) => {
    test.slow();

    const fixture = createExpenseLogFixture(80);

    for (const [index, expense] of fixture.expenses.entries()) {
      if (index % 2 === 0) {
        Object.assign(expense, {
          originalAmount: { amount: 2000, currency: "USD" },
          exchangeRate: 0.617,
        });
      }

      if (index % 5 === 0) expense.name = `Weekend groceries for everyone, purchase ${index}`;
    }

    const { partyId } = await harness.seedJoinedParty({
      fixture,
      memberParticipantId: defaultParticipants.blair.id,
    });

    await page.setViewportSize({ width: 375, height: 844 });
    await harness.navigate(`/party/${partyId}?tab=expenses`);
    const list = page.getByTestId("expense-log-list");
    await expect(list.getByRole("link").first()).toBeVisible();

    for (const width of [375, 1280]) {
      // A changing inset must move the following rows along with the first.
      await page.evaluate(
        (inset) => {
          document.documentElement.style.setProperty("--safe-area-inset-top", inset);
        },
        width === 375 ? "36px" : "0px",
      );
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(() =>
          list.evaluate((element) => {
            const boxes = [...element.querySelectorAll('a[href*="/expense/"]')].map((card) =>
              card.getBoundingClientRect(),
            );

            return (
              boxes.length > 1 &&
              boxes.slice(1).every((box, index) => Math.abs(box.top - boxes[index].bottom) <= 1)
            );
          }),
        )
        .toBe(true);
      expect(await list.getByRole("link").count()).toBeLessThan(fixture.expenses.length);
    }

    const partyPage = new PartyPage(page);
    const oldestTitle = fixture.expenses[0]!.name;
    await partyPage.scrollExpenseLogUntilVisible(oldestTitle);
    await partyPage.openExpenseInLog(oldestTitle);
    const detail = new ExpenseDetailPage(page);
    await expect(detail.heading(oldestTitle)).toBeVisible();
    await detail.goBack();

    await expect(list.getByRole("link", { name: new RegExp(oldestTitle) })).toBeVisible();
  });

  for (const width of [375, 1280]) {
    test(`restores a mixed-height expense in the middle of the list at ${width}px`, async ({
      harness,
      page,
    }) => {
      test.slow();
      const fixture = createExpenseLogFixture(180);

      for (const [index, expense] of fixture.expenses.entries()) {
        if (index % 2 === 0)
          Object.assign(expense, {
            originalAmount: { amount: 2000, currency: "USD" },
            exchangeRate: 0.617,
          });
      }

      const { partyId } = await harness.seedJoinedParty({
        fixture,
        memberParticipantId: defaultParticipants.blair.id,
      });

      await page.setViewportSize({ width, height: 844 });
      await harness.navigate(`/party/${partyId}?tab=expenses`);
      const list = page.getByTestId("expense-log-list");
      await expect(list.getByRole("link").first()).toBeVisible();

      for (let step = 0; step < 12; step++) {
        await list.evaluate((element) => {
          element.scrollTop += 600;
        });
        // Let the virtualizer measure each newly rendered group before scrolling further.
        await expect
          .poll(() =>
            list.evaluate(async (element) => {
              const before = element
                .querySelector('[role="listitem"]')
                ?.getBoundingClientRect().height;

              await new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              );

              return (
                before ===
                element.querySelector('[role="listitem"]')?.getBoundingClientRect().height
              );
            }),
          )
          .toBe(true);
      }

      const anchor = await list.evaluate((element) => {
        const bounds = element.getBoundingClientRect();

        const visible = [
          ...element.querySelectorAll<HTMLAnchorElement>('a[href*="/expense/"]'),
        ].filter((card) => {
          const box = card.getBoundingClientRect();

          return box.top >= bounds.top && box.bottom <= bounds.bottom;
        });

        const card = visible[Math.floor(visible.length / 2)];

        if (!card) throw new Error("Expected a fully visible expense in the middle of the list");

        return { href: card.getAttribute("href")!, top: card.getBoundingClientRect().top };
      });

      const row = list.locator(`a[href="${anchor.href}"]`);
      await row.click();
      await expect(page).toHaveURL(/\/expense\//);
      await expect(list).toBeHidden();
      await new ExpenseDetailPage(page).goBack();
      await expect(row).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => Math.abs((await row.boundingBox())!.y - anchor.top))
        .toBeLessThanOrEqual(1);
    });
  }

  test("renders newest expenses first and paginates into older chunks @slow", async ({
    harness,
    page,
  }) => {
    test.slow();

    const partyPage = new PartyPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const seededAmountText = formatAmountText(expenseLogJourney.seededExpenseAmountCents / 100);
    const newestTitle = createExpenseLogTitle(expenseLogJourney.expenseCount - 1);
    const secondNewestTitle = createExpenseLogTitle(expenseLogJourney.expenseCount - 2);
    const thirdNewestTitle = createExpenseLogTitle(expenseLogJourney.expenseCount - 3);
    const oldestTitle = createExpenseLogTitle(0);

    const seededParty =
      await test.step("seed a party with enough expenses to span multiple chunks", async () =>
        harness.seedJoinedParty({
          fixture: createExpenseLogFixture(),
          memberParticipantId: expenseLogJourney.memberParticipantId,
        }));

    await test.step("show the newest expenses at the top of the log", async () => {
      await harness.navigate(`/party/${seededParty.partyId}?tab=expenses`);
      await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
      await partyPage.expectVisibleExpensesInOrder([
        newestTitle,
        secondNewestTitle,
        thirdNewestTitle,
      ]);
    });

    await test.step("scroll until an older expense from the previous chunk is visible", async () => {
      await partyPage.scrollExpenseLogUntilVisible(oldestTitle);
      await partyPage.expectExpenseInLog(oldestTitle, seededAmountText);
    });

    await test.step("open the oldest expense from the log", async () => {
      await partyPage.openExpenseInLog(oldestTitle);
      await expenseDetailPage.expectLoaded(seededParty.partyId, oldestTitle, seededAmountText);
    });
  });

  test("returns a newly added expense to the top of the log", async ({ harness, page }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const expectedAmountText = formatAmountText(expenseEntryJourney.amount);

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(2),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await test.step("create a new expense from the expense log", async () => {
      await harness.navigate(`/party/${seededParty.partyId}?tab=expenses`);
      await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
      await partyPage.openAddExpense();

      await expenseEditorPage.expectLoaded();
      await expect(expenseEditorPage.titleField).not.toBeFocused();
      await expenseEditorPage.fillTitle(expenseLogJourney.newExpenseTitle);
      await expenseEditorPage.fillAmount(expenseEntryJourney.amount);

      for (const participantName of expenseEntryJourney.participantNames) {
        await expenseEditorPage.setParticipantIncluded(participantName, true);
      }

      await expenseEditorPage.save();
    });

    await test.step("show the new expense above the seeded older entries", async () => {
      await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
      await partyPage.expectVisibleExpensesInOrder([
        expenseLogJourney.newExpenseTitle,
        createExpenseLogTitle(1),
        createExpenseLogTitle(0),
      ]);
      await partyPage.expectExpenseInLog(expenseLogJourney.newExpenseTitle, expectedAmountText);
    });
  });

  test("floats the actions button over the amount without moving it on hover", async ({
    harness,
    page,
  }) => {
    const party = new PartyPage(page);
    const title = "Cabin groceries";

    await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    const card = party.expenseRow(title);
    const amount = card.getByText(formatAmountText(90));
    const actions = page.getByRole("button", { name: `Expense actions ${title}` });

    await expect(amount).toBeVisible();
    await expectActionVisibility(actions, "hidden");
    const before = await amount.boundingBox();
    await card.hover();
    await expectActionVisibility(actions, "shown");
    const button = await actions.boundingBox();

    expect(before).not.toBeNull();
    expect(button).not.toBeNull();
    expect(before!.x + before!.width).toBeGreaterThan(button!.x);
    expect(await amount.boundingBox()).toEqual(before);
    await actions.click();
    await expect(page.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
  });

  test("keeps multi-payer expenses out of the single-payer editor", async ({ harness, page }) => {
    const party = new PartyPage(page);
    const detail = new ExpenseDetailPage(page);
    const fixture = createImbalancedPartyFixture();

    const expense = {
      ...fixture.expenses[0]!,
      paidBy: {
        [defaultParticipants.alex.id]: 6000,
        [defaultParticipants.blair.id]: 3000,
      },
    };

    await harness.joinSeededParty({
      fixture: { ...fixture, expenses: [expense] },
      participantName: defaultParticipants.blair.name,
    });

    const row = party.expenseRow(expense.name);
    await expect(row).toContainText(/Paid by (Alex, Blair|Blair, Alex)/);
    await expect(row).toHaveAccessibleName(/Impact on my balance/);
    const sheet = await holdExpense(party, expense.name);
    await expect(sheet.getByRole("button", { name: "Delete" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^(Edit|Duplicate)$/ })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Delete" }).click();
    await detail.cancelDelete();

    await party.openExpenseInLog(expense.name);
    await expect(detail.editLink).toHaveCount(0);
    await detail.menuButton.click();
    await expect(detail.deleteMenuItem).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /^(Edit|Duplicate)$/ })).toHaveCount(0);
  });

  test("duplicates a saved expense from a touch hold or the detail menu", async ({
    harness,
    page,
  }) => {
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const detail = new ExpenseDetailPage(page);
    const title = "Cabin groceries";

    const { partyId } = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await test.step("hold the card and cancel the prefilled copy", async () => {
      const sheet = await holdExpense(party, title);
      await sheet.getByRole("button", { name: "Duplicate" }).click();

      await editor.expectLoaded();
      await expect(editor.titleField).toHaveValue(title);
      await expect(page.getByRole("textbox", { name: "Amount", exact: true })).toHaveValue("90");
      await expect(page.getByRole("button", { name: "Alex Paid by" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Amount for Casey" })).toHaveValue("30");
      await editor.goBack();
      await party.expectLoaded(partyId, "Weekend trip");
      await expect(party.expenseLogList.getByRole("link")).toHaveCount(1);
    });

    await test.step("save a renamed copy from the detail menu and keep the original", async () => {
      await party.openExpenseInLog(title);
      await detail.menuButton.click();
      await page.getByRole("menuitem", { name: "Duplicate" }).click();
      await editor.expectLoaded();
      await expect(editor.titleField).toHaveValue(title);
      await editor.fillTitle("More groceries");
      await editor.save();
      await detail.expectLoaded(partyId, "More groceries", formatAmountText(90));
      await detail.goBack();
      await detail.expectLoaded(partyId, title, formatAmountText(90));
      await detail.goBack();
      await party.expectVisibleExpensesInOrder(["More groceries", title]);
    });
  });

  test("edits a held expense and deletes only after confirmation in the list", async ({
    harness,
    page,
  }) => {
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const detail = new ExpenseDetailPage(page);
    const title = createExpenseLogTitle(1);
    const otherTitle = createExpenseLogTitle(0);
    const updatedTitle = "Lunch";

    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(2),
      memberParticipantId: expenseLogJourney.memberParticipantId,
    });

    await harness.navigate(`/party/${partyId}?tab=expenses`);

    await test.step("edit the first expense from the sheet", async () => {
      const sheet = await holdExpense(party, title);
      await sheet.getByRole("button", { name: "Edit" }).click();
      await editor.expectEditLoaded(partyId, title);
      await editor.fillTitle(updatedTitle);
      await editor.save();
      await detail.expectLoaded(
        partyId,
        updatedTitle,
        formatAmountText(expenseLogJourney.seededExpenseAmountCents / 100),
      );
      await detail.goBack();
      await party.expectVisibleExpensesInOrder([updatedTitle, otherTitle]);
      await expect(page.getByRole("dialog", { name: updatedTitle })).toBeHidden();
    });

    const dialog = page.getByRole("dialog", { name: "Delete expense" });
    const cancel = dialog.getByRole("button", { name: "Cancel" });

    await test.step("cancel deletion after holding the renamed expense", async () => {
      const sheet = await holdExpense(party, updatedTitle);
      await sheet.getByRole("button", { name: "Delete" }).click();
      await expect(dialog).toContainText(updatedTitle);
      await expect(cancel).toBeFocused();
      await cancel.click();
      await expect(dialog).toBeHidden();
      await party.expectVisibleExpensesInOrder([updatedTitle, otherTitle]);
    });

    await test.step("confirm deletion from the keyboard menu without leaving the log", async () => {
      const card = party.expenseRow(updatedTitle);
      await card.focus();
      await page.keyboard.press("Tab");
      const actions = page.getByRole("button", { name: `Expense actions ${updatedTitle}` });
      await expect(actions).toBeFocused();
      await expectActionVisibility(actions, "shown");
      await page.keyboard.press("Shift+Tab");
      await expect(card).toBeFocused();
      await expect(card).toHaveAttribute("data-focus-visible", "true");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await expect(cancel).toBeFocused();
      await dialog.getByRole("button", { name: "Delete expense" }).click();
      await expect(dialog).toBeHidden();
      await party.expectLoaded(partyId, "Weekend trip");
      await expect(party.expenseRow(updatedTitle)).toHaveCount(0);
      await expect(party.expenseRow(otherTitle)).toBeVisible();
      await expect(page.getByText("Expense deleted")).toBeVisible();
    });
  });

  test("returns to the expense log after editing an expense and going back once", async ({
    harness,
    page,
  }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const originalTitle = "Cabin groceries";
    const updatedTitle = "Cabin grocery run";
    const seededAmountText = formatAmountText(90);

    const seededParty = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await test.step("open an existing expense and edit it from its details", async () => {
      await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
      await partyPage.openExpenseInLog(originalTitle);
      await expenseDetailPage.expectLoaded(seededParty.partyId, originalTitle, seededAmountText);

      await expenseDetailPage.openEdit();
      await expenseEditorPage.expectEditLoaded(seededParty.partyId, originalTitle);
      await expenseEditorPage.fillTitle(updatedTitle);
      await expenseEditorPage.save();

      await expenseDetailPage.expectLoaded(seededParty.partyId, updatedTitle, seededAmountText);
    });

    await test.step("go back once to the expense log", async () => {
      await expenseDetailPage.goBack();

      await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
      await partyPage.expectExpenseInLog(updatedTitle, seededAmountText);
    });
  });

  test("deleting the last expense restores Add after scrolling it away", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 260 });
    const party = new PartyPage(page);
    const title = createExpenseLogTitle(0);

    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: expenseLogJourney.memberParticipantId,
    });

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await expect(party.expenseRow(title)).toBeVisible();
    await party.expenseLogList.evaluate((list) => list.scrollTo(0, 65));
    await expect(party.addExpenseFab).toHaveCSS("pointer-events", "none");

    const sheet = await holdExpense(party, title);
    await sheet.getByRole("button", { name: "Delete" }).click();
    await activeDialog(page, "Delete expense")
      .getByRole("button", { name: "Delete expense" })
      .click();
    await expect(party.addExpenseFab).toHaveText("Add an expense");
    await page.setViewportSize({ width: 390, height: 844 });
    await party.openAddExpense();
    await new ExpenseEditorPage(page).expectLoaded();
  });

  test("requires confirmation before deleting an expense", async ({ harness, page }) => {
    const partyPage = new PartyPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const title = createExpenseLogTitle(0);
    const seededAmountText = formatAmountText(expenseLogJourney.seededExpenseAmountCents / 100);

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: expenseLogJourney.memberParticipantId,
    });

    await harness.navigate(`/party/${seededParty.partyId}?tab=expenses`);
    await partyPage.openExpenseInLog(title);
    await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);

    await test.step("keep the expense when deletion is canceled", async () => {
      await expenseDetailPage.openDeleteConfirmation();
      await expenseDetailPage.cancelDelete();
      await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);
    });

    await test.step("delete the expense only after confirmation", async () => {
      await expenseDetailPage.openDeleteConfirmation();
      await expenseDetailPage.confirmDelete();

      await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
      await expect(partyPage.expenseRow(title)).toHaveCount(0);
      await expect(page.getByText("Expense deleted")).toBeVisible();
    });
  });

  test("keeps the saved detail on Back and recovers the draft from a direct edit link", async ({
    harness,
    page,
  }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const title = "Cabin groceries";
    const seededAmountText = formatAmountText(90);

    const seededParty = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
    await partyPage.openExpenseInLog(title);
    await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);

    await expenseDetailPage.openEdit();
    await expenseEditorPage.expectEditLoaded(seededParty.partyId, title);
    const editPath = new URL(page.url()).pathname;
    const draftTitle = "Cabin supplies";
    await expenseEditorPage.fillTitle(draftTitle);
    await expenseEditorPage.goBack();
    await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);

    await harness.goto(editPath);
    await expect(expenseEditorPage.titleField).toHaveValue(draftTitle);
    await expenseEditorPage.save();
    await expenseDetailPage.expectLoaded(seededParty.partyId, draftTitle, seededAmountText);
    await expenseDetailPage.goBack();
    await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
    await partyPage.expectExpenseInLog(draftTitle, seededAmountText);
  });

  test("opens the selected attachment on the first gallery render", async ({ harness, page }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const title = "Cabin groceries";
    const seededAmountText = formatAmountText(90);

    const seededParty = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await partyPage.openExpenseInLog(title);
    await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);
    await expenseDetailPage.openEdit();
    await expenseEditorPage.expectEditLoaded(seededParty.partyId, title);

    await page
      .locator('input[aria-label="Upload photo"]')
      .setInputFiles(["public/pwa-64x64.png", "public/pwa-192x192.png"]);

    const attachmentButtons = page.getByRole("button", { name: "View photo" });
    await expect(attachmentButtons).toHaveCount(2);
    await attachmentButtons.nth(1).click();

    await expect(page).toHaveURL(/\?media=1$/);
    await expect(page.locator("[data-media-gallery-image]")).toHaveJSProperty("naturalWidth", 192);
    await page.goBack();
    await expenseEditorPage.expectEditLoaded(seededParty.partyId, title);
    await activeScreen(page).getByRole("button", { name: "Remove photo" }).nth(1).click();
    await expect(attachmentButtons).toHaveCount(1);
    await attachmentButtons.click();
    await expect(page.locator("[data-media-gallery-image]")).toHaveJSProperty("naturalWidth", 64);
  });

  test("keeps gallery controls available while an attachment is loading", async ({
    harness,
    page,
  }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const title = "Cabin groceries";
    const seededAmountText = formatAmountText(90);

    const seededParty = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await partyPage.openExpenseInLog(title);
    await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);
    await expenseDetailPage.openEdit();
    await expenseEditorPage.expectEditLoaded(seededParty.partyId, title);

    await page
      .locator('input[aria-label="Upload photo"]')
      .setInputFiles(["public/pwa-64x64.png", "public/pwa-192x192.png"]);
    await expect(page.getByRole("button", { name: "View photo" })).toHaveCount(2);

    await page.evaluate(() => {
      window.Image = new Proxy(window.Image, {
        construct(ImageConstructor, args, newTarget) {
          const image = Reflect.construct(ImageConstructor, args, newTarget);
          Object.defineProperty(image, "src", {
            configurable: true,
            set(_src: string) {},
          });

          return image;
        },
      });
    });

    await page.getByRole("button", { name: "View photo" }).nth(1).click();

    await expect(page).toHaveURL(/\?media=1$/);
    await expect(page.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Previous" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next" })).toBeVisible();
    await expect(page.locator("[data-media-gallery-image]")).toHaveCount(0);

    await page.getByRole("button", { name: "Previous" }).click();
    await expect(page).toHaveURL(/\?media=0$/);
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page).toHaveURL(/\?media=1$/);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).not.toHaveURL(/[?&]media=/);
  });

  test("continues gallery dismissal after release and retains the photo through button close", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${seededParty.partyId}/add`);
    await page.locator('input[aria-label="Upload photo"]').setInputFiles("public/pwa-192x192.png");
    const attachment = page.getByRole("button", { name: "View photo" });
    await attachment.click();
    const image = page.locator("[data-media-gallery-image]");
    await expect(image).toBeVisible();
    await expect(page.locator("[data-media-gallery-overlay]")).not.toHaveAttribute(
      "data-entering",
      "true",
    );
    const box = await image.boundingBox();

    if (!box) throw new Error("Expected the gallery image");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 160, { steps: 4 });
    await expect.poll(async () => (await image.boundingBox())?.y ?? 0).toBeGreaterThan(box.y + 150);
    const releasedBox = await image.boundingBox();
    await page.mouse.up();
    await expect(image).toHaveCount(1);
    await expect
      .poll(async () => (await image.boundingBox())?.y ?? 0)
      .toBeGreaterThan(releasedBox?.y ?? Infinity);
    await expect(page).not.toHaveURL(/[?&]media=/);
    await expect(image).toHaveCount(0);
    await attachment.click();
    await expect(image).toBeVisible();

    const slowExit = await page.addStyleTag({
      content: "[data-media-gallery-overlay][data-exiting] { animation-duration: 1s !important; }",
    });

    await page.getByRole("button", { name: "Close", exact: true }).click({ force: true });
    await expect(page.locator("[data-media-gallery-overlay]")).toHaveAttribute(
      "data-exiting",
      "true",
    );
    await expect(image).toHaveCount(1);
    await slowExit.evaluate((element) => element.parentNode?.removeChild(element));
    await expect(image).toHaveCount(0);
  });

  test("keeps the gallery backdrop opaque during off-center pinch zoom", async ({
    harness,
    page,
  }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${seededParty.partyId}/add`);
    await page.locator('input[aria-label="Upload photo"]').setInputFiles("public/pwa-192x192.png");
    await page.getByRole("button", { name: "View photo" }).click();
    const image = page.locator("[data-media-gallery-image]");
    const overlay = page.locator("[data-media-gallery-overlay]");
    await expect(image).toBeVisible();
    const box = await image.boundingBox();

    if (!box) throw new Error("Expected the gallery image");

    // Below 1x the image springs straight back, so polling can miss it.
    // Record every scale the image is given instead.
    const scales = await image.evaluateHandle((element) => {
      const target = element.parentElement!;
      const seen: number[] = [];
      new MutationObserver(() => {
        seen.push(new DOMMatrixReadOnly(getComputedStyle(target).transform).a);
      }).observe(target, { attributes: true, attributeFilter: ["style"] });

      return seen;
    });

    for (const deltaY of [-20, -50, -100, 600]) {
      // Ctrl+wheel is use-gesture's desktop pinch input, including rubber-banding below 1x.
      await image.dispatchEvent("wheel", {
        deltaY,
        ctrlKey: true,
        clientX: box.x + box.width / 2,
        clientY: box.y + box.height / 2 - 70,
        bubbles: true,
        cancelable: true,
      });

      if (deltaY < 0) {
        await expect.poll(() => scales.evaluate((seen) => seen.at(-1))).toBeGreaterThan(1);
      } else {
        await expect.poll(() => scales.evaluate((seen) => Math.min(...seen))).toBeLessThan(1);
      }

      await expectGalleryBackdrop(overlay, "dimmed");
    }
  });

  test("restores the gallery backdrop after closing with a drag gesture", async ({
    harness,
    page,
  }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const expenseDetailPage = new ExpenseDetailPage(page);
    const title = "Cabin groceries";
    const seededAmountText = formatAmountText(90);

    const seededParty = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await partyPage.openExpenseInLog(title);
    await expenseDetailPage.expectLoaded(seededParty.partyId, title, seededAmountText);
    await expenseDetailPage.openEdit();
    await expenseEditorPage.expectEditLoaded(seededParty.partyId, title);

    await page.locator('input[aria-label="Upload photo"]').setInputFiles("public/pwa-192x192.png");

    const attachmentButton = page.getByRole("button", { name: "View photo" });
    await attachmentButton.click();

    const overlay = page.locator("[data-media-gallery-overlay]");
    const image = page.locator("[data-media-gallery-image]");

    const slowExitAnimation = await page.addStyleTag({
      content: `
        [data-media-gallery-overlay][data-exiting] {
          animation-duration: 1s !important;
        }
      `,
    });

    await expectGalleryBackdrop(overlay, "dimmed");
    await expect(image).toBeVisible();

    const imageBox = await image.boundingBox();

    if (!imageBox) {
      throw new Error("Expected the gallery image to have a bounding box");
    }

    const centerX = imageBox.x + imageBox.width / 2;
    const centerY = imageBox.y + imageBox.height / 2;
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    await page.mouse.move(centerX, centerY + 200, { steps: 10 });
    await page.mouse.up();

    await expect(page).not.toHaveURL(/[?&]media=/);
    await expect(overlay).toHaveAttribute("data-exiting", "true");
    await expectGalleryBackdrop(overlay, "clear");

    // SAFETY: attachmentButton is a button locator; evaluate invokes its native click during the overlay exit animation.
    await attachmentButton.evaluate((element) => (element as HTMLElement).click());

    await expect(page).toHaveURL(/\?media=0$/);
    await expectGalleryBackdrop(overlay, "dimmed");
    await slowExitAnimation.evaluate((element) => element.parentNode?.removeChild(element));

    await page.getByRole("button", { name: "Close" }).click();
    await expect(overlay).toBeHidden();
    await attachmentButton.click();

    await expect(page).toHaveURL(/\?media=0$/);
    await expectGalleryBackdrop(overlay, "dimmed");
  });

  test("keeps expense draft values when validation fails", async ({ harness, page }) => {
    const partyPage = new PartyPage(page);
    const expenseEditorPage = new ExpenseEditorPage(page);
    const draftAmount = 12.34;

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${seededParty.partyId}?tab=expenses`);
    await partyPage.expectLoaded(seededParty.partyId, "Weekend trip");
    await partyPage.openAddExpense();

    await expenseEditorPage.expectLoaded();
    await expenseEditorPage.fillAmount(draftAmount);
    await expenseEditorPage.save();

    await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}/add(?:\\?.*)?$`));
    await expect(expenseEditorPage.amountField).toHaveValue(draftAmount.toFixed(2));
    await expect(page.getByText("Title is required")).toBeVisible();
  });
});

test.describe("Expense flow on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });

  test("shows saved attachments before payers and returns from the selected photo", async ({
    page,
    harness,
  }) => {
    const party = new PartyPage(page);
    const detail = new ExpenseDetailPage(page);
    const editor = new ExpenseEditorPage(page);
    const title = "Cabin groceries";

    const { partyId } = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await party.openExpenseInLog(title);
    await detail.expectLoaded(partyId, title, "90.00");

    const screen = activeScreen(page);
    const sections = screen.getByRole("term").filter({ hasText: /^(Attachments|Paid by|Shares)$/ });

    await expect(sections).toHaveText(["Paid by", "Shares"]);

    await detail.openEdit();
    await editor.expectEditLoaded(partyId, title);
    await screen
      .getByLabel("Upload photo", { exact: true })
      .setInputFiles(["public/pwa-64x64.png", "public/pwa-192x192.png"]);

    const photos = screen.getByRole("button", { name: "View photo" });

    await expect(photos).toHaveCount(2);
    await editor.save();
    await detail.expectLoaded(partyId, title, "90.00");
    await expect(sections).toHaveText(["Attachments", "Paid by", "Shares"]);
    await photos.nth(1).tap();
    await expect(page).toHaveURL(/\?media=1$/);
    await expect(page.locator("[data-media-gallery-image]")).toHaveJSProperty("naturalWidth", 192);
    await page.goBack();
    await detail.expectLoaded(partyId, title, "90.00");
    await expect(photos).toHaveCount(2);
    await detail.goBack();
    await party.expectLoaded(partyId, "Weekend trip");
  });

  test("cancels at the original scroll offset, then adds, views and edits a split", async ({
    page,
    harness,
  }) => {
    test.slow();
    const party = new PartyPage(page);
    const editor = new ExpenseEditorPage(page);
    const detail = new ExpenseDetailPage(page);

    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(60),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${partyId}?tab=expenses`);
    await party.expectLoaded(partyId, "Weekend trip");
    const scrollTop = () => party.expenseLogList.evaluate((list) => list.scrollTop);
    await scrollUpToRevealAdd(party.expenseLogList, 940);
    await expect.poll(scrollTop).toBe(940);
    await party.addExpenseFab.tap();
    await editor.expectLoaded();
    await editor.fillTitle("Discard me");
    await editor.backButton.tap();
    await party.expectLoaded(partyId, "Weekend trip");
    await expect.poll(scrollTop).toBe(940);

    await party.addExpenseFab.tap();
    await editor.expectLoaded();
    await expect(editor.titleField).toHaveValue("");
    await expect(activeScreen(page).getByRole("tablist")).toHaveCount(0);
    await editor.fillTitle("Riverside lunch");
    await editor.fillAmount(84);
    await editor.saveButton.tap();
    const checks = page.getByRole("dialog", { name: "Expense checks" });
    await expect(checks).toContainText("Include at least one person");
    await page.goBack();
    await expect(checks).toBeHidden();
    await expect(editor.titleField).toHaveValue("Riverside lunch");
    await activeScreen(page).getByText("Include all", { exact: true }).tap();
    await expect(
      activeScreen(page).getByRole("banner").getByRole("button", { name: "Save" }),
    ).toBeInViewport({ ratio: 1 });
    await editor.saveButton.tap();
    await party.expectLoaded(partyId, "Weekend trip");
    const row = party.expenseRow("Riverside lunch");
    await expect(row).toBeInViewport({ ratio: 1 });
    await row.tap();
    await detail.expectLoaded(partyId, "Riverside lunch", "84.00");
    await expect(detail.editLink).toBeInViewport({ ratio: 1 });
    await detail.editLink.tap();
    await editor.expectEditLoaded(partyId, "Riverside lunch");
    await activeScreen(page).getByRole("button", { name: "Increase shares for Blair" }).tap();
    await expect(activeScreen(page).getByLabel("Amount for Blair", { exact: true })).toHaveValue(
      "42",
    );
    await editor.saveButton.tap();
    await detail.expectLoaded(partyId, "Riverside lunch", "84.00");
    await expect(
      activeScreen(page)
        .getByRole("listitem")
        .filter({ hasText: "Blair" })
        .filter({ hasText: "42.00" }),
    ).toBeVisible();
    await detail.backButton.tap();
    await party.expectLoaded(partyId, "Weekend trip");
    await expect(row).toBeInViewport({ ratio: 1 });
  });

  test("solo party keeps shortcuts reachable in Spanish with safe areas", async ({
    page,
    harness,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fixture = createCreatorOnlyPartyFixture();
    const { alex } = defaultParticipants;
    fixture.party.name = "Fin de semana en la playa con todo el equipo";
    const { partyId } = await harness.seedParty(fixture);
    await harness.seedPartyList({
      username: "Alex",
      locale: "es",
      parties: { [partyId]: true },
      participantInParties: { [partyId]: alex.id },
    });
    await harness.goto(`/party/${partyId}?tab=expenses`);
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--safe-area-inset-top", "44px");
      document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px");
    });
    const screen = activeScreen(page);
    const add = screen.getByRole("button", { name: "Añadir un gasto" });
    await expect(add).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => screen.evaluate((node) => node.scrollWidth <= node.clientWidth))
      .toBe(true);
    const solo = screen.getByRole("heading", { name: "Solo estás tú en el Grupo" });
    const participants = screen.getByRole("link", { name: "Añadir participantes" });
    await expect(solo).toBeVisible();
    await participants.tap();
    await screen.getByRole("textbox", { name: "Añadir a alguien" }).fill("Sam");
    await screen.getByRole("button", { name: "Guardar", exact: true }).tap();
    await expect(screen.getByRole("heading", { name: "Aún no hay gastos" })).toBeVisible();
    await expect(solo).toHaveCount(0);
    await expect(participants).toHaveCount(0);
    const settings = screen.getByRole("link", { name: /Ajustes del Grupo Edita/ });
    await settings.tap();
    await expect(screen.getByRole("heading", { name: "Configuración del Grupo" })).toBeVisible();
    await page.goBack();
    await screen.getByRole("button", { name: /Invitar a amigos/ }).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await add.tap();
    await expect(screen.getByLabel("Título", { exact: true })).toBeVisible();
  });

  test("keeps Spanish actions inside the safe area at 320px", async ({ page, harness }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const { partyId } = await harness.seedParty(createExpenseLogFixture(2));
    await harness.seedPartyList({
      username: "Blair",
      locale: "es",
      parties: { [partyId]: true },
      participantInParties: { [partyId]: defaultParticipants.blair.id },
    });
    await harness.goto(`/party/${partyId}/add`);
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--safe-area-inset-top", "44px");
      document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px");
    });
    const screen = activeScreen(page);
    const title = "Desayuno en la terraza del hotel";
    const save = screen.getByRole("button", { name: "Guardar", exact: true });
    const edit = screen.getByRole("link", { name: "Editar", exact: true });

    async function checkLayout(action: Locator) {
      await expect(action).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() => screen.evaluate((node) => node.scrollWidth <= node.clientWidth))
        .toBe(true);
      await expect
        .poll(() =>
          screen
            .getByRole("button", { name: "Volver", exact: true })
            .evaluate((node) => node.getBoundingClientRect().top),
        )
        .toBeGreaterThanOrEqual(44);
      await expect
        .poll(() => action.evaluate((node) => node.getBoundingClientRect().bottom))
        .toBeLessThanOrEqual(606);
    }

    await screen.getByLabel("Título", { exact: true }).fill(title);
    const amount = screen.getByLabel("Cantidad", { exact: true });
    await amount.tap();
    await expect(page).toHaveURL(/calculator=amount/);
    await page.keyboard.type("36");
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(/calculator=/);
    await screen.getByText("Incluir todos", { exact: true }).tap();
    await checkLayout(save);
    await page.screenshot({ path: test.info().outputPath("es-add.png") });
    await save.tap();
    await expect(screen.getByRole("heading", { name: title })).toBeVisible();
    await checkLayout(edit);
    await page.screenshot({ path: test.info().outputPath("es-detail.png") });
    await edit.tap();
    await expect(screen.getByLabel("Título", { exact: true })).toHaveValue(title);
    await checkLayout(save);
  });
});
