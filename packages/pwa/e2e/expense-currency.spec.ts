import {
  createExpenseLogFixture,
  createExpenseLogTitle,
  createPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { enterCalculatorValue } from "./harness/calculator";
import { expect, test } from "./harness/trizum.fixture";
import { PartyPage } from "./pages/party.page";
import { ExpenseDetailPage } from "./pages/expense-detail.page";

test.describe("Currency display", () => {
  test.use({ locale: "en-US" });

  test("honors the saved Spanish app language in an English browser", async ({ harness, page }) => {
    const [{ partyId }] = await harness.seedParties([createExpenseLogFixture(1)]);
    await harness.seedPartyList({
      username: "Alex",
      locale: "es",
      parties: { [partyId]: true },
      participantInParties: { [partyId]: defaultParticipants.alex.id },
    });
    await harness.gotoParty(partyId);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await new PartyPage(page).expectExpenseInLog(createExpenseLogTitle(0), "12,34 €");
  });
});

test("defaults to the party currency when adding and reopening an expense", async ({
  harness,
  page,
}) => {
  const fixture = createPartyFixture();

  const { partyId } = await harness.seedJoinedParty({
    fixture: { ...fixture, party: { ...fixture.party, currency: "USD" } },
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);
  const currency = page.getByRole("button", { name: /Currency$/ });
  const amount = page.getByLabel("Amount", { exact: true });

  await expect(currency).toHaveText(/^USD/);
  await page.getByLabel("Title", { exact: true }).fill("Dinner in dollars");
  await enterCalculatorValue(amount, "25");
  const includeAll = page.getByRole("checkbox", { name: "Include all", exact: true });
  await includeAll.press("Space");
  await expect(includeAll).toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  const detail = new ExpenseDetailPage(page);
  await expect(detail.heading("Dinner in dollars")).toBeVisible();
  await expect(page.getByText("$25.00", { exact: true }).first()).toBeVisible();
  await detail.openEdit();
  await expect(currency).toHaveText(/^USD/);
  await expect(amount).toHaveValue("25");
});

for (const width of [390, 1280]) {
  test(`swaps currency with the converted field and preserves conversion details at ${width}px`, async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/api/exchange-rates?base=EUR", (route) =>
      route.fulfill({
        json: {
          base: "EUR",
          rates: {
            EUR: { rate: 1, date: "2099-01-01" },
            USD: { rate: 1.25, date: "2099-01-01" },
          },
        },
      }),
    );

    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${partyId}/add`);
    await expect(page.getByRole("heading", { name: "New expense" })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const cached = localStorage.getItem("trizum.exchange-rates.v1.EUR");

          return cached ? JSON.parse(cached).rates.USD.rate : null;
        }),
      )
      .toBe(1.25);

    const currency = page.getByRole("button", { name: /Currency$/ });
    const amount = page.getByLabel("Amount", { exact: true });
    const amountBox = await amount.boundingBox();
    const currencyBox = await currency.boundingBox();

    if (!amountBox || !currencyBox) throw new Error("Expected visible amount and currency fields");
    expect(Math.abs(amountBox.y - currencyBox.y)).toBeLessThan(2);
    expect(currencyBox.x).toBeGreaterThan(amountBox.x + amountBox.width);

    const original = page.getByLabel("Original amount (USD)", { exact: true });
    const converted = page.getByLabel("Converted amount (EUR)", { exact: true });
    await enterCalculatorValue(amount, "100");

    for (let cycle = 0; cycle < 2; cycle++) {
      await currency.click();
      await page.getByRole("option", { name: /^USD/ }).click();
      await expect(original).toHaveValue("100");
      await expect(converted).toHaveValue("80");
      await currency.click();
      await page.getByRole("option", { name: /^EUR/ }).click();
      await expect(amount).toHaveValue("100");
    }

    await page.getByLabel("Title", { exact: true }).fill("Dinner abroad");
    const includeAll = page.getByRole("checkbox", { name: "Include all", exact: true });
    await includeAll.focus();
    await includeAll.press("Space");
    await expect(includeAll).toBeChecked();
    await currency.click();
    await page.getByRole("option", { name: /^USD/ }).click();
    await enterCalculatorValue(original, "25");
    await expect(converted).toHaveJSProperty("readOnly", true);
    await expect(converted).toHaveValue("20");

    const convertedBox = await converted.boundingBox();
    const selectedCurrencyBox = await currency.boundingBox();
    const originalBox = await original.boundingBox();
    const rateBox = await page.getByLabel("Exchange rate (EUR/USD)", { exact: true }).boundingBox();

    if (!convertedBox || !selectedCurrencyBox || !originalBox || !rateBox)
      throw new Error("Expected visible conversion fields");
    expect(Math.abs(convertedBox.y - originalBox.y)).toBeLessThan(2);
    expect(convertedBox.x).toBeGreaterThan(originalBox.x + originalBox.width);
    expect(selectedCurrencyBox.y).toBeGreaterThan(convertedBox.y + convertedBox.height);
    expect(Math.abs(selectedCurrencyBox.y - rateBox.y)).toBeLessThan(2);
    expect(selectedCurrencyBox.x).toBeGreaterThan(rateBox.x + rateBox.width);

    await enterCalculatorValue(page.getByLabel("Exchange rate (EUR/USD)", { exact: true }), "0.75");
    await expect(converted).toHaveValue("18.75");

    if (width === 390) {
      await currency.click();
      await page.getByRole("button", { name: "USD", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Currency" })).toBeHidden();
      await expect(page.getByLabel("Exchange rate (EUR/USD)", { exact: true })).toHaveValue("0.75");
      await expect(converted).toHaveValue("18.75");
    }

    if (width === 390) await page.setViewportSize({ width, height: 520 });
    await original.click();
    const calculator = page.getByRole("application", { name: "Calculator" });
    await expect(calculator).toBeVisible();
    await calculator.getByRole("button", { name: "4", exact: true }).click();
    await expect(converted).toHaveValue("3");
    await calculator.getByRole("button", { name: "0", exact: true }).click();
    await expect(converted).toHaveValue("30");
    await expect(original).toHaveValue("40");
    await expect(converted).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const totalBox = await converted.boundingBox();
        const calculatorBox = await calculator.boundingBox();

        return Boolean(
          totalBox && calculatorBox && totalBox.y + totalBox.height <= calculatorBox.y,
        );
      })
      .toBe(true);
    const calculatorScreenshot = test.info().outputPath("expense-conversion-calculator.png");
    await page.screenshot({ path: calculatorScreenshot });
    await test
      .info()
      .attach("Live converted amount", { path: calculatorScreenshot, contentType: "image/png" });
    await calculator.getByRole("button", { name: "Calculate result", exact: true }).click();
    await expect(calculator).toBeHidden();
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByText("All expense checks passed", { exact: true })).toBeVisible();
    await expect(page.getByText("Complete the required details", { exact: true })).toBeHidden();
    await expect(
      page.getByText("Add expense details to get started", { exact: true }),
    ).toBeHidden();
    const screenshotPath = test.info().outputPath("expense-conversion.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await test
      .info()
      .attach("Expense conversion", { path: screenshotPath, contentType: "image/png" });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const detail = new ExpenseDetailPage(page);
    await expect(detail.heading("Dinner abroad")).toBeVisible();
    await expect(page.getByText("1 USD = 0.75 EUR", { exact: true })).toBeVisible();
    await detail.openEdit();
    await expect(page.getByRole("heading", { name: "Editing Dinner abroad" })).toBeVisible();
    await expect(original).toHaveValue("40");
    await expect(page.getByLabel("Exchange rate (EUR/USD)", { exact: true })).toHaveValue("0.75");
    await expect(converted).toHaveValue("30");
  });
}

test("edits participant amounts in the expense currency and preserves their original values", async ({
  harness,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/exchange-rates?base=EUR", (route) =>
    route.fulfill({
      json: {
        base: "EUR",
        rates: { EUR: { rate: 1, date: "2099-01-01" }, USD: { rate: 1.25, date: "2099-01-01" } },
      },
    }),
  );

  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);
  await page.getByLabel("Title", { exact: true }).fill("Foreign participant amounts");
  await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "120");
  const includeAll = page.getByRole("checkbox", { name: "Include all", exact: true });
  await includeAll.focus();
  await includeAll.press("Space");
  await expect(includeAll).toBeChecked();
  await page.getByRole("button", { name: /Currency$/ }).click();
  await page.getByRole("option", { name: /^USD/ }).click();
  const alex = page.getByLabel("Amount for Alex", { exact: true });
  const blair = page.getByLabel("Amount for Blair", { exact: true });
  const casey = page.getByLabel("Amount for Casey", { exact: true });
  await expect(alex).toHaveValue("40");
  await expect(blair).toHaveValue("40");
  await enterCalculatorValue(alex, "30");
  await expect(blair).toHaveValue("45");
  await page.getByRole("button", { name: "Increase shares for Blair", exact: true }).click();
  await expect(blair).toHaveValue("60");
  await expect(casey).toHaveValue("30");
  await enterCalculatorValue(page.getByLabel("Exchange rate (EUR/USD)", { exact: true }), "0.75");
  await expect(page.getByLabel("Converted amount (EUR)", { exact: true })).toHaveValue("90");
  await expect(alex).toHaveValue("30");
  await alex.click();
  const calculator = page.getByRole("application", { name: "Calculator" });
  await calculator.getByRole("button", { name: "2", exact: true }).click();
  await calculator.getByRole("button", { name: "4", exact: true }).click();
  await expect(alex).toHaveValue("24");
  await expect(blair).toHaveValue("64");
  await expect(casey).toHaveValue("32");
  await calculator.getByRole("button", { name: "Calculate result", exact: true }).click();
  await expect(calculator).toBeHidden();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const detail = new ExpenseDetailPage(page);
  await expect(detail.heading("Foreign participant amounts")).toBeVisible();
  await expect(page.getByText(/€18\.00/, { exact: true })).toBeVisible();
  await detail.openEdit();
  await expect(alex).toHaveValue("24");
  await expect(blair).toHaveValue("64");
  await expect(casey).toHaveValue("32");
  await enterCalculatorValue(page.getByLabel("Exchange rate (EUR/USD)", { exact: true }), "0.5");
  await expect(alex).toHaveValue("24");
  await expect(page.getByLabel("Converted amount (EUR)", { exact: true })).toHaveValue("60");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(detail.heading("Foreign participant amounts")).toBeVisible();
  await expect(page.getByText(/€12\.00/, { exact: true })).toBeVisible();
});
