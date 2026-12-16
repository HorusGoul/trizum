import type { Page } from "@playwright/test";
import type { MigrationData } from "../src/models/migrationData.ts";
import {
  createExpenseLogFixture,
  createPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { enterCalculatorValue } from "./harness/calculator";
import { visibleSheetBounds } from "./harness/sheet-surface";
import { expect, test, type BrowserHarness } from "./harness/trizum.fixture";

const scrollTargetParticipant = {
  id: "participant-traveler-24",
  name: "Traveler 24",
} as const;

const bottomScrollTargetParticipant = {
  id: "participant-zed-last",
  name: "ZZZ Last Traveler",
} as const;

const receiptImagePath = "public/pwa-64x64.png";

function createScrollableParticipantFixture() {
  const fixture = createPartyFixture();

  const extraParticipants = Object.fromEntries(
    Array.from({ length: 24 }, (_, index) => {
      const participantNumber = index + 1;

      const participant = {
        id: `participant-traveler-${participantNumber}`,
        name: `Traveler ${participantNumber}`,
      };

      return [participant.id, participant];
    }),
  );

  return {
    ...fixture,
    party: {
      ...fixture.party,
      participants: {
        ...fixture.party.participants,
        ...extraParticipants,
        [bottomScrollTargetParticipant.id]: bottomScrollTargetParticipant,
      },
    },
  };
}

async function navigateToAddExpense({
  fixture = createExpenseLogFixture(1),
  harness,
}: {
  fixture?: MigrationData;
  harness: BrowserHarness;
}) {
  const seededParty = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.seedPartyList({
    username: "Harness User",
    phone: "",
    lastOpenedPartyId: seededParty.partyId,
    parties: {
      [seededParty.partyId]: true,
    },
    participantInParties: {
      [seededParty.partyId]: defaultParticipants.blair.id,
    },
  });
  await harness.navigate(`/party/${seededParty.partyId}/add`);

  return seededParty;
}

async function startInvalidSplit(page: Page) {
  await page.getByLabel("Title", { exact: true }).fill("Lunch");
  await page.getByRole("checkbox", { name: /^Include all/ }).press("Space");
  await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "30");

  const alex = page.getByLabel("Amount for Alex", { exact: true });
  const calculator = page.getByRole("application", { name: "Calculator" });
  const passed = page.getByText("All expense checks passed", { exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });

  await expect(passed).toBeVisible();
  await alex.click();
  await expect(calculator).toBeVisible();
  await page.keyboard.type("25+");
  await page.keyboard.press("Enter");
  await expect(calculator.getByRole("alert")).toHaveText("Invalid calculation");
  await expect(passed).toBeHidden();
  await alex.focus();

  return { alex, calculator, passed, save };
}

test.describe("Expense calculator", () => {
  test("preserves every cursor step in a fast swipe and clamps at both ends", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 700, height: 800 });
    await navigateToAddExpense({ harness });
    await page.getByLabel("Amount", { exact: true }).click();
    const calculator = page.getByRole("application", { name: "Calculator" });
    await expect(calculator).toHaveCSS("transform", "none");

    for (const digit of "123456") {
      await calculator.getByRole("button", { name: digit, exact: true }).click();
    }

    const expression = calculator.getByLabel("Calculator expression", { exact: true });

    async function swipe(distance: number) {
      const box = await expression.boundingBox();

      if (!box) throw new Error("Expected the calculator expression");
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + distance, y);
      await page.mouse.up();
    }

    await swipe(-60);
    await calculator.getByRole("button", { name: "9", exact: true }).click();
    await expect(expression).toHaveText("1239|456");

    await swipe(300);
    await calculator.getByRole("button", { name: "8", exact: true }).click();
    await expect(expression).toHaveText("12394568|");

    await swipe(-300);
    await calculator.getByRole("button", { name: "7", exact: true }).click();
    await expect(expression).toHaveText("7|12394568");
  });

  test("keeps one continuous sheet surface during overdrag at wider mobile widths", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 700, height: 800 });
    await navigateToAddExpense({ harness });
    await page.getByLabel("Amount", { exact: true }).click();

    const calculator = page.getByRole("application", { name: "Calculator" });
    await expect(calculator).toBeVisible();
    await expect
      .poll(async () => {
        const box = await calculator.boundingBox();

        return box ? Math.abs(box.y + box.height - 800) : Infinity;
      })
      .toBeLessThan(1);
    const handle = page.locator("[data-calculator-sheet-drag-handle]");
    const surface = page.locator("[data-sheet-surface]");
    const handleBox = await handle.boundingBox();

    if (!handleBox) throw new Error("Expected a visible calculator drag handle");
    const x = handleBox.x + handleBox.width / 2;
    const y = handleBox.y + handleBox.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 100, { steps: 10 });

    await expect
      .poll(async () => {
        const box = await calculator.boundingBox();

        return box ? box.y + box.height : Infinity;
      })
      .toBeLessThan(800);
    await expect
      .poll(async () => {
        const containerBox = await calculator.boundingBox();
        const surfaceBox = await visibleSheetBounds(surface);

        if (!containerBox) return Infinity;

        return Math.max(
          Math.abs(containerBox.x - surfaceBox.x),
          Math.abs(containerBox.width - surfaceBox.width),
          Math.abs(containerBox.y - surfaceBox.y),
          Math.abs(surfaceBox.bottom - 800),
        );
      })
      .toBeLessThan(1);
    await page.screenshot({ path: test.info().outputPath("calculator-overdrag.png") });

    await page.mouse.up();
    await expect
      .poll(async () => {
        const box = await calculator.boundingBox();

        return box ? Math.abs(box.y + box.height - 800) : Infinity;
      })
      .toBeLessThan(1);
  });

  test("opens without native input and replaces selected amounts", async ({ harness, page }) => {
    await page.setViewportSize({ width: 1280, height: 633 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(amountField).toHaveAttribute("inputmode", "none");
    await expect(amountField).toHaveJSProperty("readOnly", true);
    await expect(calculator.getByText("Amount", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByRole("button", { name: "Decimal point", exact: true }).click();
    await page.getByRole("button", { name: "3", exact: true }).click();
    await expect(amountField).toHaveValue("12.3");

    await page.goBack();
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await calculator.getByRole("button", { name: "7", exact: true }).click();
    await expect(amountField).toHaveValue("7");

    await calculator.getByRole("button", { name: "Calculate result", exact: true }).click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(
      calculator.getByRole("button", { name: "Close calculator", exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();
  });

  test("keeps division by zero editable through Enter, Equals, outside click and Save", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    await navigateToAddExpense({ harness });
    const title = page.getByLabel("Title", { exact: true });
    const amount = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });
    const error = calculator.getByRole("alert");

    await title.fill("Dinner");
    await page.getByRole("checkbox", { name: "Include all", exact: true }).press("Space");
    await enterCalculatorValue(amount, "42");
    await amount.click();
    await expect(calculator).toBeVisible();
    await page.keyboard.type("10/0");
    await page.keyboard.press("Enter");
    await expect(error).toHaveText("Invalid calculation");
    await calculator.getByRole("button", { name: "Calculate result" }).click();
    await expect(error).toBeVisible();
    await title.click();
    await expect(error).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).press("Enter");
    await expect(error).toBeVisible();
    await expect(amount).toHaveValue("42");

    await page.keyboard.press("Backspace");
    await page.keyboard.press("2");
    await expect(error).toBeHidden();
    await calculator.getByRole("button", { name: "Calculate result" }).click();
    await expect(calculator).toBeHidden();
    await expect(amount).toHaveValue("5");
  });

  test("keeps incomplete arithmetic open on mobile and cancels back to the original amount", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await navigateToAddExpense({ harness });
    const amount = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await enterCalculatorValue(amount, "42");
    await amount.click();
    await expect(calculator).toBeVisible();
    await page.keyboard.type("10+");
    await calculator.getByRole("button", { name: "Calculate result" }).click();
    await expect(calculator.getByRole("alert")).toHaveText("Invalid calculation");
    await calculator.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(calculator).toBeHidden();
    await expect(page).toHaveURL(/\/add$/);
    await expect(amount).toHaveValue("42");
  });

  test("applies an operator to a selected existing amount", async ({ harness, page }) => {
    await page.setViewportSize({ width: 1280, height: 633 });
    await navigateToAddExpense({ harness });

    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await enterCalculatorValue(amountField, "12");
    await amountField.click();
    await expect(calculator).toBeVisible();

    await calculator.getByRole("button", { name: "Add", exact: true }).click();
    await calculator.getByRole("button", { name: "3", exact: true }).click();

    await expect(amountField).toHaveValue("15");
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
  });

  test.describe("mobile touch", () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });

    test("tapping the amount field keeps the calculator open", async ({ harness, page }) => {
      const seededParty = await harness.seedJoinedParty({
        fixture: createExpenseLogFixture(1),
        memberParticipantId: defaultParticipants.blair.id,
      });

      await harness.seedPartyList({
        username: "Harness User",
        phone: "",
        lastOpenedPartyId: seededParty.partyId,
        parties: {
          [seededParty.partyId]: true,
        },
        participantInParties: {
          [seededParty.partyId]: defaultParticipants.blair.id,
        },
      });
      await harness.navigate(`/party/${seededParty.partyId}/add`);

      const calculator = page.getByRole("application", { name: "Calculator" });

      await page.getByLabel("Amount", { exact: true }).tap();
      await expect(page).toHaveURL(/\/add\?calculator=amount$/);
      await expect(calculator.getByText("Amount", { exact: true })).toBeVisible();

      // oxlint-disable-next-line trizum-e2e/screen-readiness -- Check that the dismissed or opened state survives the delayed focus events.
      await page.waitForTimeout(500);
      await expect(page).toHaveURL(/\/add\?calculator=amount$/);
      await expect(calculator).toBeVisible();
    });

    test("preserves the mobile scroll allowance through a rapid close and reopen", async ({
      harness,
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 520 });
      await page.clock.install();
      await navigateToAddExpense({
        fixture: createScrollableParticipantFixture(),
        harness,
      });

      const targetCheckbox = page.getByRole("checkbox", {
        name: bottomScrollTargetParticipant.name,
        exact: true,
      });

      await targetCheckbox.scrollIntoViewIfNeeded();
      await targetCheckbox.setChecked(true, { force: true });
      await expect(targetCheckbox).toBeChecked();

      const participantAmountField = page.getByLabel(
        `Amount for ${bottomScrollTargetParticipant.name}`,
        { exact: true },
      );

      await participantAmountField.scrollIntoViewIfNeeded();
      await participantAmountField.evaluate((element) => {
        element.scrollIntoView({ block: "end", inline: "nearest" });
      });

      const calculator = page.getByRole("application", { name: "Calculator" });
      await participantAmountField.click();
      await expect(page).toHaveURL(
        new RegExp(`/add\\?calculator=share-${bottomScrollTargetParticipant.id}$`),
      );
      await expect(calculator).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() =>
            Number.parseFloat(
              window
                .getComputedStyle(document.documentElement)
                .getPropertyValue("--calculator-mobile-scroll-allowance"),
            ),
          ),
        )
        .toBeGreaterThan(0);

      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/add$/);
      await expect(calculator).not.toBeVisible();

      await participantAmountField.click();
      await expect(page).toHaveURL(
        new RegExp(`/add\\?calculator=share-${bottomScrollTargetParticipant.id}$`),
      );
      await expect(calculator).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() =>
            Number.parseFloat(
              window
                .getComputedStyle(document.documentElement)
                .getPropertyValue("--calculator-mobile-scroll-allowance"),
            ),
          ),
        )
        .toBeGreaterThan(0);

      await expect(calculator).toHaveCSS("transform", "none");
      await expect
        .poll(async () => {
          const fieldBox = await participantAmountField.boundingBox();
          const calculatorBox = await calculator.boundingBox();

          if (!fieldBox || !calculatorBox) {
            return Number.POSITIVE_INFINITY;
          }

          return Math.round(fieldBox.y + fieldBox.height - calculatorBox.y);
        })
        .toBeLessThanOrEqual(0);

      await page.clock.runFor(700);
      await page.clock.resume();

      await expect
        .poll(() =>
          page.evaluate(() =>
            Number.parseFloat(
              window
                .getComputedStyle(document.documentElement)
                .getPropertyValue("--calculator-mobile-scroll-allowance"),
            ),
          ),
        )
        .toBeGreaterThan(0);
      await expect
        .poll(async () => {
          const fieldBox = await participantAmountField.boundingBox();
          const calculatorBox = await calculator.boundingBox();

          if (!fieldBox || !calculatorBox) {
            return Number.POSITIVE_INFINITY;
          }

          return Math.round(fieldBox.y + fieldBox.height - calculatorBox.y);
        })
        .toBeLessThanOrEqual(0);
    });
  });

  test("closes without growing duplicate calculator history entries", async ({ harness, page }) => {
    await page.setViewportSize({ width: 1280, height: 633 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });

    await harness.navigate(`/party/${seededParty.partyId}/add`);
    await expect(page).toHaveURL(/\/add$/);

    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });
    const initialHistoryLength = await page.evaluate(() => window.history.length);

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await calculator.getByRole("button", { name: "7", exact: true }).click();
    await calculator.getByRole("button", { name: "Calculate result", exact: true }).click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();

    const historyLengthAfterFirstClose = await page.evaluate(() => window.history.length);
    expect(historyLengthAfterFirstClose).toBe(initialHistoryLength + 1);

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await calculator.getByRole("button", { name: "8", exact: true }).click();
    await calculator.getByRole("button", { name: "Calculate result", exact: true }).click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();

    const historyLengthAfterSecondClose = await page.evaluate(() => window.history.length);
    expect(historyLengthAfterSecondClose).toBe(historyLengthAfterFirstClose);
  });

  test("reopens from browser Forward after a calculator-initiated close", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 633 });
    await navigateToAddExpense({ harness });

    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();
    await expect(calculator.getByText("Amount", { exact: true })).toBeVisible();
  });

  test("shows the active amount field label while editing", async ({ harness, page }) => {
    await page.setViewportSize({ width: 1280, height: 633 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const calculator = page.getByRole("application", { name: "Calculator" });

    await page.getByLabel("Amount", { exact: true }).click();
    await expect(calculator.getByText("Amount", { exact: true })).toBeVisible();

    await page.goBack();
    await expect(calculator).not.toBeVisible();

    const blairCheckbox = page.getByRole("checkbox", {
      name: defaultParticipants.blair.name,
      exact: true,
    });

    await blairCheckbox.setChecked(true, { force: true });
    await expect(blairCheckbox).toBeChecked();

    const participantAmountField = page.getByLabel(`Amount for ${defaultParticipants.blair.name}`, {
      exact: true,
    });

    await participantAmountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=share-participant-blair$/);
    await expect(
      calculator.getByText(`Amount for ${defaultParticipants.blair.name}`, { exact: true }),
    ).toBeVisible();
  });

  test("tabbing to another amount keeps an invalid split open for correction", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await navigateToAddExpense({ harness, fixture: createPartyFixture() });
    const { alex, calculator, passed, save } = await startInvalidSplit(page);
    const blair = page.getByLabel("Amount for Blair", { exact: true });

    // Browsers differ in whether Tab includes the checkbox and stepper buttons.
    for (
      let step = 0;
      step < 6 && !(await blair.evaluate((el) => el === document.activeElement));
      step++
    ) {
      await page.keyboard.press("Tab");
    }

    await expect(blair).toBeFocused();
    await page.keyboard.press("Enter");
    await save.press("Enter");
    await expect(page).toHaveURL(/calculator=share-participant-alex/);
    await expect(calculator.getByLabel("Calculator expression")).toHaveText("25+|");
    await expect(passed).toBeHidden();
    await expect(alex).toHaveValue("10");

    await alex.focus();
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/add$/);
    await expect(alex).toHaveValue("25");
    await expect(passed).toBeVisible();
    await save.click();
    await expect(page.getByRole("heading", { name: "Lunch", exact: true })).toBeVisible();
  });

  test("filtering the group keeps an invalid split open until explicitly canceled", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await navigateToAddExpense({ harness, fixture: createScrollableParticipantFixture() });
    const { alex, calculator, passed, save } = await startInvalidSplit(page);
    const search = page.getByRole("searchbox", { name: "Search participants" });

    for (
      let step = 0;
      step < 6 && !(await search.evaluate((el) => el === document.activeElement));
      step++
    ) {
      await page.keyboard.press("Shift+Tab");
    }

    await expect(search).toBeFocused();
    await search.fill("Blair");
    await expect(page.getByLabel("Amount for Casey", { exact: true })).toBeHidden();
    await expect(alex).toBeVisible();
    await save.press("Enter");
    await expect(calculator.getByLabel("Calculator expression")).toHaveText("25+|");
    await expect(passed).toBeHidden();
    await calculator.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(alex).toBeHidden();
    await expect(passed).toBeVisible();
    await search.clear();
    await expect(page.getByLabel("Shares for Alex", { exact: true })).toHaveValue("1");
  });

  test("keeps fractional participant split when closing an unchanged amount calculator", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 633 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "90");

    const blairCheckbox = page.getByRole("checkbox", {
      name: defaultParticipants.blair.name,
      exact: true,
    });

    await blairCheckbox.setChecked(true, { force: true });
    await expect(blairCheckbox).toBeChecked();

    const blairSharesField = page.getByLabel(`Shares for ${defaultParticipants.blair.name}`, {
      exact: true,
    });

    const blairAmountField = page.getByLabel(`Amount for ${defaultParticipants.blair.name}`, {
      exact: true,
    });

    await expect(blairSharesField).toBeVisible();
    await expect(blairAmountField).toHaveValue("90");

    await blairAmountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=share-participant-blair$/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/add$/);

    await expect(blairSharesField).toBeVisible();
    await expect(blairAmountField).toHaveValue("90");

    await blairAmountField.click();
    await expect(page).toHaveURL(/calculator=share-participant-blair/);
    await page.keyboard.type("10/0");
    await expect(page.getByRole("alert").filter({ hasText: "Invalid calculation" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/add$/);
    await expect(blairSharesField).toBeVisible();
    await expect(blairAmountField).toHaveValue("90");
  });

  test("keeps the participant field visible on mobile", async ({ harness, page }) => {
    await page.setViewportSize({ width: 390, height: 520 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createScrollableParticipantFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const targetCheckbox = page.getByRole("checkbox", {
      name: scrollTargetParticipant.name,
      exact: true,
    });

    await targetCheckbox.scrollIntoViewIfNeeded();
    await targetCheckbox.setChecked(true, { force: true });
    await expect(targetCheckbox).toBeChecked();

    const participantAmountField = page.getByLabel(`Amount for ${scrollTargetParticipant.name}`, {
      exact: true,
    });

    await participantAmountField.scrollIntoViewIfNeeded();
    await participantAmountField.evaluate((element) => {
      element.scrollIntoView({ block: "end", inline: "nearest" });
    });

    const scrollYBefore = await page.evaluate(() => window.scrollY);
    expect(scrollYBefore).toBeGreaterThan(100);

    await participantAmountField.click();
    await expect
      .poll(async () =>
        page.evaluate(() => new URLSearchParams(window.location.search).get("calculator")),
      )
      .toBe(`share-${scrollTargetParticipant.id}`);
    await expect
      .poll(async () => Math.round(await page.evaluate(() => window.scrollY)))
      .toBeGreaterThan(Math.round(scrollYBefore) - 8);

    const calculator = page.getByRole("application", { name: "Calculator" });
    await expect(calculator).toBeVisible();
    await expect
      .poll(async () => {
        const fieldBox = await participantAmountField.boundingBox();
        const calculatorBox = await calculator.boundingBox();

        if (!fieldBox || !calculatorBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(fieldBox.y + fieldBox.height - calculatorBox.y);
      })
      .toBeLessThanOrEqual(0);
  });

  test("adds mobile scroll allowance for the last participant field", async ({ harness, page }) => {
    await page.setViewportSize({ width: 390, height: 520 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createScrollableParticipantFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const targetCheckbox = page.getByRole("checkbox", {
      name: bottomScrollTargetParticipant.name,
      exact: true,
    });

    await targetCheckbox.scrollIntoViewIfNeeded();
    await targetCheckbox.setChecked(true, { force: true });
    await expect(targetCheckbox).toBeChecked();

    const participantAmountField = page.getByLabel(
      `Amount for ${bottomScrollTargetParticipant.name}`,
      { exact: true },
    );

    await participantAmountField.scrollIntoViewIfNeeded();
    await participantAmountField.evaluate((element) => {
      element.scrollIntoView({ block: "end", inline: "nearest" });
    });

    const scrollHeightBefore = await page.evaluate(() => document.documentElement.scrollHeight);

    await participantAmountField.click();
    await expect
      .poll(async () =>
        page.evaluate(() => new URLSearchParams(window.location.search).get("calculator")),
      )
      .toBe(`share-${bottomScrollTargetParticipant.id}`);

    const calculator = page.getByRole("application", { name: "Calculator" });
    await expect(calculator).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(() =>
          Number.parseFloat(
            window
              .getComputedStyle(document.documentElement)
              .getPropertyValue("--calculator-mobile-scroll-allowance"),
          ),
        ),
      )
      .toBeGreaterThan(0);
    await expect
      .poll(async () => page.evaluate(() => document.documentElement.scrollHeight))
      .toBeGreaterThan(scrollHeightBefore);
    await expect
      .poll(async () => {
        const fieldBox = await participantAmountField.boundingBox();
        const calculatorBox = await calculator.boundingBox();

        if (!fieldBox || !calculatorBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(fieldBox.y + fieldBox.height - calculatorBox.y);
      })
      .toBeLessThanOrEqual(0);
  });

  test("shows mobile attachments while the calculator is open", async ({ harness, page }) => {
    await page.setViewportSize({ width: 390, height: 520 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    await page
      .locator('input[aria-label="Upload photo"]')
      .setInputFiles(Array.from({ length: 4 }, () => receiptImagePath));
    await expect(page.getByRole("button", { name: "View photo" })).toHaveCount(4);

    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();

    const attachmentsToolbarShell = page.locator("[data-calculator-attachment-toolbar]");
    const attachmentsToolbar = page.getByRole("toolbar", { name: "Attachments" });

    const firstAttachmentButton = attachmentsToolbar.getByRole("button", {
      name: "View attachment 1",
      exact: true,
    });

    const fourthAttachmentButton = attachmentsToolbar.getByRole("button", {
      name: "View attachment 4",
      exact: true,
    });

    await expect(attachmentsToolbar).toBeVisible();

    for (let attachmentNumber = 1; attachmentNumber <= 4; attachmentNumber++) {
      const attachmentButton = attachmentsToolbar.getByRole("button", {
        name: `View attachment ${attachmentNumber}`,
        exact: true,
      });

      await expect(attachmentButton).toBeVisible();
      await expect(attachmentButton).toHaveAttribute("aria-pressed", "false");
    }

    await expect
      .poll(async () => {
        const toolbarBox = await attachmentsToolbarShell.boundingBox();

        if (!toolbarBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(toolbarBox.y);
      })
      .toBe(0);
    await expect
      .poll(async () =>
        attachmentsToolbarShell.evaluate((element) => {
          const style = window.getComputedStyle(element);
          const backgroundColor = style.backgroundColor;

          return {
            backdropFilter: style.backdropFilter,
            hasTransparentBackground:
              backgroundColor.startsWith("rgba(") || backgroundColor.includes("/"),
          };
        }),
      )
      .toEqual({
        backdropFilter: "none",
        hasTransparentBackground: false,
      });
    await expect
      .poll(async () => {
        const toolbarBox = await attachmentsToolbar.boundingBox();
        const buttonBox = await firstAttachmentButton.boundingBox();

        if (!toolbarBox || !buttonBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(buttonBox.x - toolbarBox.x);
      })
      .toBe(16);
    await expect(page.getByRole("region", { name: "Attachment preview" })).toHaveCount(0);

    await firstAttachmentButton.click();
    const attachmentPreview = page.getByRole("region", { name: "Attachment preview" });

    const closeAttachmentPreviewButton = page.getByRole("button", {
      name: "Close attachment preview",
      exact: true,
    });

    await expect(attachmentPreview).toBeVisible();
    await expect(firstAttachmentButton).toHaveAttribute("aria-pressed", "true");
    await expect(
      attachmentsToolbar.getByRole("button", {
        name: "View attachment 2",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect
      .poll(async () => {
        const toolbarBox = await attachmentsToolbar.boundingBox();
        const closeButtonBox = await closeAttachmentPreviewButton.boundingBox();

        if (!toolbarBox || !closeButtonBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(
          toolbarBox.x + toolbarBox.width - (closeButtonBox.x + closeButtonBox.width),
        );
      })
      .toBe(16);
    await expect
      .poll(async () => {
        const toolbarBox = await attachmentsToolbarShell.boundingBox();
        const previewBox = await attachmentPreview.boundingBox();

        if (!toolbarBox || !previewBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.abs(Math.round(previewBox.y - (toolbarBox.y + toolbarBox.height)));
      })
      .toBeLessThanOrEqual(1);
    await expect
      .poll(async () => {
        const previewBox = await attachmentPreview.boundingBox();
        const viewport = page.viewportSize();

        if (!previewBox || !viewport) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(viewport.height - (previewBox.y + previewBox.height));
      })
      .toBeLessThanOrEqual(1);

    await attachmentPreview.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();
    await expect(firstAttachmentButton).toHaveAttribute("aria-pressed", "false");
    await expect(fourthAttachmentButton).toHaveAttribute("aria-pressed", "true");

    await closeAttachmentPreviewButton.click();
    await expect(attachmentPreview).not.toBeVisible();
    await expect(fourthAttachmentButton).toHaveAttribute("aria-pressed", "false");
    await expect(fourthAttachmentButton).toBeFocused();

    await page.mouse.click(10, 120);
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();
  });

  test("closes from outside taps without focusing another field", async ({ harness, page }) => {
    await page.setViewportSize({ width: 390, height: 520 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const amountField = page.getByLabel("Amount", { exact: true });
    const titleField = page.getByLabel("Title", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();

    await titleField.click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();
    await expect(amountField).not.toBeFocused();
    await expect(titleField).not.toBeFocused();

    // oxlint-disable-next-line trizum-e2e/screen-readiness -- Check that the dismissed or opened state survives the delayed focus events.
    await page.waitForTimeout(1600);
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();
  });

  test("reopens from keyboard focus after close suppression expires", async ({ harness, page }) => {
    await page.setViewportSize({ width: 1280, height: 633 });
    await page.clock.install();
    await navigateToAddExpense({ harness });

    const titleField = page.getByLabel("Title", { exact: true });
    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();

    await page.clock.fastForward(1600);
    await page.clock.resume();

    await titleField.focus();
    await expect(titleField).toBeFocused();
    await page.keyboard.press("Tab");

    await expect(amountField).toBeFocused();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();
  });

  test("animates browser back close without resetting scroll on mobile", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 520 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createScrollableParticipantFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const targetCheckbox = page.getByRole("checkbox", {
      name: scrollTargetParticipant.name,
      exact: true,
    });

    await targetCheckbox.scrollIntoViewIfNeeded();
    await targetCheckbox.setChecked(true, { force: true });
    await expect(targetCheckbox).toBeChecked();

    const participantAmountField = page.getByLabel(`Amount for ${scrollTargetParticipant.name}`, {
      exact: true,
    });

    await participantAmountField.scrollIntoViewIfNeeded();
    await participantAmountField.evaluate((element) => {
      element.scrollIntoView({ block: "end", inline: "nearest" });
    });

    const scrollYBefore = await page.evaluate(() => window.scrollY);
    expect(scrollYBefore).toBeGreaterThan(100);

    await participantAmountField.click();
    await expect
      .poll(async () =>
        page.evaluate(() => new URLSearchParams(window.location.search).get("calculator")),
      )
      .toBe(`share-${scrollTargetParticipant.id}`);

    const calculator = page.getByRole("application", { name: "Calculator" });
    await expect(calculator).toBeVisible();
    await expect
      .poll(async () => {
        const fieldBox = await participantAmountField.boundingBox();
        const calculatorBox = await calculator.boundingBox();

        if (!fieldBox || !calculatorBox) {
          return Number.POSITIVE_INFINITY;
        }

        return Math.round(fieldBox.y + fieldBox.height - calculatorBox.y);
      })
      .toBeLessThanOrEqual(0);
    await expect
      .poll(async () => Math.round(await page.evaluate(() => window.scrollY)))
      .toBeGreaterThanOrEqual(Math.round(scrollYBefore) - 8);

    await page.evaluate(() => {
      // SAFETY: Both callbacks share the scroll-sampling hooks installed by this same test on window; each hook is optional after cleanup.
      const testWindow = window as typeof window & {
        __calculatorBackScrollSamples?: number[];
        __stopCalculatorBackScrollSamples?: () => void;
      };

      testWindow.__calculatorBackScrollSamples = [];

      let animationFrameId = 0;

      function sampleScroll() {
        testWindow.__calculatorBackScrollSamples?.push(window.scrollY);
        animationFrameId = window.requestAnimationFrame(sampleScroll);
      }

      sampleScroll();
      testWindow.__stopCalculatorBackScrollSamples = () => {
        window.cancelAnimationFrame(animationFrameId);
      };
    });

    await page.goBack();
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).toBeVisible({ timeout: 100 });

    await expect(calculator).not.toBeVisible();
    await expect(participantAmountField).not.toBeFocused();
    // oxlint-disable-next-line trizum-e2e/screen-readiness -- Check that the dismissed or opened state survives the delayed focus events.
    await page.waitForTimeout(1600);
    await expect(page).toHaveURL(/\/add$/);
    await expect(calculator).not.toBeVisible();
    await expect
      .poll(async () => {
        const scrollYAfterClose = Math.round(await page.evaluate(() => window.scrollY));

        return Math.abs(scrollYAfterClose - Math.round(scrollYBefore));
      })
      .toBeLessThanOrEqual(8);

    const scrollSamplesDuringBackClose = await page.evaluate(() => {
      // SAFETY: Both callbacks share the scroll-sampling hooks installed by this same test on window; each hook is optional after cleanup.
      const testWindow = window as typeof window & {
        __calculatorBackScrollSamples?: number[];
        __stopCalculatorBackScrollSamples?: () => void;
      };

      testWindow.__stopCalculatorBackScrollSamples?.();

      return testWindow.__calculatorBackScrollSamples ?? [];
    });

    expect(scrollSamplesDuringBackClose.length).toBeGreaterThan(0);
    const minScrollYDuringBackClose = Math.min(...scrollSamplesDuringBackClose);
    expect(minScrollYDuringBackClose).toBeGreaterThanOrEqual(Math.round(scrollYBefore) - 8);
  });

  test("accepts supported physical keyboard input while open", async ({ harness, page }) => {
    await page.setViewportSize({ width: 1280, height: 633 });

    const seededParty = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(1),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      lastOpenedPartyId: seededParty.partyId,
      parties: {
        [seededParty.partyId]: true,
      },
      participantInParties: {
        [seededParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.navigate(`/party/${seededParty.partyId}/add`);

    const amountField = page.getByLabel("Amount", { exact: true });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);

    await page.keyboard.type("12,5");
    await expect(amountField).toHaveValue("12.5");

    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/add$/);

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);

    await page.keyboard.type("12+3*2");
    await expect(amountField).toHaveValue("18");

    await page.keyboard.press("Backspace");
    await expect(amountField).toHaveValue("12.5");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Invalid calculation" })).toBeVisible();

    await page.keyboard.press("2");
    await expect(amountField).toHaveValue("18");
    await page.keyboard.press("Escape");
    await expect(amountField).toHaveValue("12.5");
    await expect(page).toHaveURL(/\/add$/);
  });

  test("lets Enter and Space activate a focused calculator keypad button", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 633 });
    await navigateToAddExpense({ harness });

    const amountField = page.getByLabel("Amount", { exact: true });
    const calculator = page.getByRole("application", { name: "Calculator" });

    await amountField.click();
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();

    const sevenButton = calculator.getByRole("button", { name: "7", exact: true });
    await sevenButton.focus();
    await expect(sevenButton).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(amountField).toHaveValue("7");
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();
    await expect(sevenButton).toBeFocused();

    await page.keyboard.press("Space");

    await expect(amountField).toHaveValue("77");
    await expect(page).toHaveURL(/\/add\?calculator=amount$/);
    await expect(calculator).toBeVisible();
    await expect(sevenButton).toBeFocused();
  });
});
