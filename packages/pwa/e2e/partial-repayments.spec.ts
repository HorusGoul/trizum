import { enterCalculatorValue } from "./harness/calculator";
import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpensePage } from "./pages/expense.page";
import { PartyPage } from "./pages/party.page";
import { PayPage } from "./pages/pay.page";

test.use({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });

for (const payer of [true, false]) {
  const role = payer ? "payer" : "recipient";

  test(`the ${role} can record part of a repayment and settle the rest`, async ({
    harness,
    page,
  }) => {
    const { alex, blair } = defaultParticipants;
    const fixture = createSettlementPartyFixture();
    const recipient = { ...alex, paymentMethods: { paypal: "alex" } };

    const { partyId } = await harness.seedJoinedParty({
      fixture: {
        ...fixture,
        party: {
          ...fixture.party,
          participants: {
            ...fixture.party.participants,
            [alex.id]: recipient,
          },
        },
      },
      memberParticipantId: payer ? blair.id : alex.id,
    });

    const party = new PartyPage(page);
    const pay = new PayPage(page);
    const receipt = new ExpensePage(page);

    const action = {
      actionLabel: payer ? ("Pay" as const) : ("Mark as paid" as const),
      fromLabel: payer ? "Blair (me)" : "Blair",
      toLabel: payer ? "Alex" : "Alex (me)",
    };

    await harness.navigate(`/party/${partyId}?tab=balances`);
    await party.openSettlementAction(action);
    await pay.expectLoaded(action.actionLabel);

    await expect(
      page.getByRole("heading", { name: payer ? /To Alex/ : /From Blair/ }),
    ).toBeVisible();
    await expect(pay.markAsPaidButton).toHaveAccessibleName("Record 30,00 €");

    const field = page.getByRole("textbox", {
      name: payer ? "Amount to pay (EUR)" : "Amount received (EUR)",
    });

    const link = page.getByRole("link", { name: "Open PayPal" });
    await expect(field).toHaveValue("30");

    if (payer) {
      await expect(link).toHaveAttribute("href", "https://paypal.me/alex/30.00EUR");
      await enterCalculatorValue(field, "0");
      await expect(page.getByText("Amount must be greater than 0")).toBeVisible();
      await expect(pay.markAsPaidButton).toBeDisabled();
      await expect(link).toHaveCount(0);

      await enterCalculatorValue(field, "30.01");
      await expect(page.getByText("Enter an amount up to 30,00 €.")).toBeVisible();
      await expect(pay.markAsPaidButton).toBeDisabled();
      await expect(link).toHaveCount(0);
    }

    const calculator = page.getByRole("application", { name: "Calculator" });
    const record = page.getByRole("button", { name: "Record 12,34 €" });
    await field.click();
    await expect(calculator).toBeVisible();
    await page.keyboard.type("12.34");
    await expect(record).toBeDisabled();
    await expect(link).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(calculator).toBeHidden();
    await expect(record).toBeEnabled();
    await expect(field).toHaveAccessibleDescription("17,66 € left of 30,00 €");

    if (payer) {
      await expect(link).toHaveAttribute("href", "https://paypal.me/alex/12.34EUR");
    } else {
      await expect(link).toHaveCount(0);
    }

    const path = test.info().outputPath(`partial-repayment-${role}.png`);
    await page.screenshot({ path, animations: "disabled" });
    await test.info().attach(`Partial repayment as ${role}`, {
      path,
      contentType: "image/png",
    });
    await record.click();
    await receipt.expectLoaded("Partial payment to Alex");
    await expect(page.getByText("Partial payment recorded. 17,66 € remaining.")).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: "Alex" })).toContainText("12,34 €");
    await page.getByRole("button", { name: /^Created .* by/ }).click();
    const timeline = page.getByRole("dialog", { name: "Timeline" });
    await expect(timeline.getByText("Blair paid 12,34 € to Alex")).toBeVisible();
    await timeline.getByRole("button", { name: "Close" }).click();
    await expect(timeline).toBeHidden();

    await page.goBack();
    await harness.recalculatePartyBalances(partyId);
    await expect(page.getByTestId("balance-action-card")).toContainText("17,66 €");
    await party.openSettlementAction(action);
    await expect(field).toHaveValue("17.66");
    await pay.completeSettlement();
    await receipt.expectLoaded("Paid debt to Alex");
    await page.goBack();
    await harness.recalculatePartyBalances(partyId);
    await party.expectFullySettled();
  });
}

test("rejects malformed, stale and reversed payment links", async ({ harness, page }) => {
  const { alex, blair } = defaultParticipants;

  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: blair.id,
  });

  for (const [from, to, amount, message] of [
    [blair.id, alex.id, "0", "Go back and try again"],
    [blair.id, blair.id, "3000", "This debt is no longer available"],
    [blair.id, alex.id, "3001", "This payment has changed"],
    [alex.id, blair.id, "3000", "This payment has changed"],
  ]) {
    await harness.goto(`/party/${partyId}/pay?fromId=${from}&toId=${to}&amount=${amount}`);
    await expect(page.getByText(message, { exact: false })).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(new PayPage(page).markAsPaidButton).toHaveCount(0);
  }

  await page.getByRole("button", { name: "Go Back" }).click();
  await expect(page.getByRole("button", { name: /^Pay 30/ })).toBeVisible();
});

test("cancel keeps the suggested amount and repeat taps record only once", async ({
  harness,
  page,
}) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}?tab=balances`);
  const pay = page.getByRole("button", { name: /^Pay 30/ });
  const panel = page.getByRole("tabpanel", { name: "Balances" });
  await page.setViewportSize({ width: 320, height: 480 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pay).toBeVisible();
  await panel.evaluate((element) => {
    element.scrollTop = 12;
  });

  await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBe(12);
  await pay.click();
  const field = page.getByRole("textbox", { name: /Amount to pay/ });
  await enterCalculatorValue(field, "10");
  await page.getByRole("button", { name: "Go Back" }).click();
  await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBe(12);
  await pay.click();
  await expect(field).toHaveValue("30");
  await enterCalculatorValue(field, "10");
  await page.getByRole("button", { name: "Record 10,00 €" }).dblclick();
  await new ExpensePage(page).expectLoaded("Partial payment to Alex");
  await page.goBack();
  await harness.recalculatePartyBalances(partyId);
  await expect(page.getByRole("button", { name: /^Pay 20/ })).toBeVisible();
});
