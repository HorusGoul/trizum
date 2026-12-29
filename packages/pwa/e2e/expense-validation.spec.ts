import { enterCalculatorValue } from "./harness/calculator";
import { visibleSheetBounds } from "./harness/sheet-surface";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test("Save opens Expense checks for an empty split", async ({ harness, page }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);
  const report = page.getByRole("button", { name: "1 issue must be resolved" });
  const dialog = page.getByRole("dialog", { name: "Expense checks" });
  const save = page.getByRole("button", { name: "Save", exact: true });

  await page.getByLabel("Title", { exact: true }).fill("Lunch");
  await expect(report).toBeHidden();
  await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "25");
  await expect(report).toBeVisible();
  await expect(page.getByText("Include at least one person")).toHaveCount(0);
  await save.click();
  await expect(dialog).toContainText("Include at least one person");
  await dialog.getByRole("button", { name: "Review expense" }).click();
  await expect(dialog).toBeHidden();

  await page
    .getByRole("checkbox", { name: defaultParticipants.alex.name, exact: true })
    .press("Space");
  await expect(page.getByText("All expense checks passed")).toBeVisible();
  await save.click();
  await expect(page.getByRole("heading", { name: "Lunch", exact: true })).toBeVisible();
});

test("Expense checks follows Back, cancels and dismisses without losing the draft", async ({
  harness,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);
  const title = page.getByLabel("Title", { exact: true });
  const amount = page.getByLabel("Amount", { exact: true });
  await title.fill("Lunch");
  await enterCalculatorValue(amount, "25");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Expense checks" });
  await expect(dialog).toContainText("Include at least one person");
  const count = () => page.evaluate(() => window.__internal_getStackState?.().openSheetCount);
  await expect.poll(count).toBe(1);
  await dialog.getByRole("button", { name: "Review expense" }).click({ trial: true });
  const top = async () => (await visibleSheetBounds(dialog)).y;
  const open = await top();
  // Drive the same sheet callbacks used by native predictive Back.
  const gesture = await page.evaluateHandle(() => window.__internal_beginSheetBackGesture?.());
  await gesture.evaluate((back) => back?.update(0.5));
  await expect.poll(top).toBeGreaterThan(open + 30);
  await gesture.evaluate((back) => back?.end(false));
  await gesture.dispose();
  await expect.poll(top).toBeCloseTo(open, 0);
  await expect.poll(count).toBe(1);
  await page.evaluate(() => window.__internal_beginSheetBackGesture?.()?.end(true));
  await expect(dialog).toBeHidden();
  await expect.poll(count).toBe(0);
  await expect(title).toHaveValue("Lunch");
  await expect(amount).toHaveValue("25");
});

for (const width of [320, 1280]) {
  test(`an amount error appears in Expense checks without moving Currency at ${width}px`, async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });

    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${partyId}/add`);
    await page.getByLabel("Title", { exact: true }).fill("Lunch");
    await page.getByRole("checkbox", { name: "Include all" }).press("Space");
    const amount = page.getByLabel("Amount", { exact: true });
    const currency = page.getByRole("button", { name: /Currency$/ });
    await enterCalculatorValue(amount, "25");
    await enterCalculatorValue(amount, "0");
    await expect(page.getByText("Amount must be greater than 0")).toBeVisible();

    const amountBox = await amount.boundingBox();
    const currencyBox = await currency.boundingBox();

    if (!amountBox || !currencyBox) throw new Error("Missing amount or currency");
    expect(Math.abs(amountBox.y - currencyBox.y)).toBeLessThan(2);

    await page.getByRole("button", { name: "1 issue must be resolved" }).click();
    const dialog = page.getByRole("dialog", { name: "Expense checks" });
    await expect(dialog).toContainText("Amount must be greater than 0");
    await dialog.getByRole("button", { name: "Review expense" }).click();
    await enterCalculatorValue(amount, "25");
    await expect(page.getByText("All expense checks passed")).toBeVisible();
  });
}
