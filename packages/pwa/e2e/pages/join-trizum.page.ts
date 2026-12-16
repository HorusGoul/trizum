import { expect, type Locator, type Page } from "@playwright/test";
import { activeScreen, waitForNavigationComplete } from "../harness/activeScreen";

export class JoinTrizumPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly codeField: Locator;
  readonly joinButton: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    this.heading = screen.getByRole("heading", { name: "Join a party" });
    this.codeField = screen.getByLabel("Link or code");
    this.joinButton = screen.getByRole("button", { name: "Join" });
  }

  async expectLoaded() {
    await waitForNavigationComplete(this.page, /\/join(?:\?.*)?$/, { ready: this.heading });
    await expect(
      activeScreen(this.page).getByRole("button", { name: /Scan QR code/ }),
    ).toBeVisible();
    await expect(this.codeField).toBeVisible();
  }

  async joinWithLinkOrCode(value: string) {
    await this.codeField.fill(value);
    await this.joinButton.click();
  }

  async joinWithCode(code: string) {
    await this.joinWithLinkOrCode(code);
  }
}
