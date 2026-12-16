import { expect, type Locator, type Page } from "@playwright/test";
import { activeScreen, waitForNavigationComplete } from "../harness/activeScreen";

export class PayPage {
  readonly page: Page;
  readonly markAsPaidButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.markAsPaidButton = activeScreen(page).getByRole("button", { name: "Mark as paid" });
  }

  async expectLoaded(title: "Pay" | "Mark as paid") {
    await waitForNavigationComplete(this.page, /\/party\/[^/]+\/pay\?.+/, {
      ready: activeScreen(this.page).getByRole("heading", { exact: true, name: title }),
    });
    await expect(this.markAsPaidButton).toBeVisible();
  }

  async expectSearchParams(params: { amount: string; fromId: string; toId: string }) {
    await expect
      .poll(() => {
        const url = new URL(this.page.url());

        return {
          amount: url.searchParams.get("amount"),
          fromId: url.searchParams.get("fromId"),
          toId: url.searchParams.get("toId"),
        };
      })
      .toEqual(params);
  }

  async completeSettlement() {
    await this.markAsPaidButton.click();
  }
}
