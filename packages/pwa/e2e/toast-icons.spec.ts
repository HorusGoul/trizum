import type { Locator } from "@playwright/test";
import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

// The result icon is the icon slot's direct svg child. Playwright treats a
// zero-sized element as hidden, so this fails if anything squeezes it out.
async function expectToastIconVisible(toast: Locator) {
  await expect(toast).toBeVisible();
  await expect(toast.locator("[data-icon] > svg")).toBeVisible();
}

test.describe("Toast icons", () => {
  test("show on plain success toasts", async ({ page }) => {
    await page.goto("/settings");
    await page.getByRole("button", { name: /Edit profile/ }).click();
    await page.getByLabel("Username", { exact: true }).fill("Toast tester");
    await page.getByRole("button", { name: "Save" }).click();

    await expectToastIconVisible(
      page.locator("[data-sonner-toast]").filter({ hasText: "Settings saved" }),
    );
  });

  test("show on promise toasts once they resolve", async ({ harness, page }) => {
    const seeded = await harness.joinSeededParty({
      fixture: createSettlementPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await harness.navigate(
      `/party/${seeded.partyId}/pay?fromId=${defaultParticipants.blair.id}&toId=${defaultParticipants.alex.id}&amount=3000`,
    );
    await page.getByRole("button", { name: "Mark as paid" }).click();

    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Debt settled" });
    await expect(toast).toHaveAttribute("data-type", "success");
    await expectToastIconVisible(toast);
  });
});
