import { expect, type Locator, type Page } from "@playwright/test";

export class WhoAreYouPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly saveButton: Locator;
  readonly joinAsSomeoneNewButton: Locator;
  readonly joinSheet: Locator;
  readonly newParticipantNameField: Locator;
  readonly joinPartyButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole("heading", { name: "Who are you?" });
    this.saveButton = page.getByRole("button", { name: /save|guardar/i });
    this.joinAsSomeoneNewButton = page.getByRole("button", { name: "Join as someone new" });
    this.joinSheet = page.getByRole("dialog", { name: "Join as someone new" });
    this.newParticipantNameField = this.joinSheet.getByRole("textbox", { name: /^Your name/ });
    this.joinPartyButton = this.joinSheet.getByRole("button", { name: "Join party" });
  }

  async expectLoaded() {
    await expect(this.page).toHaveURL(/\/party\/[^/]+\/who(?:\?.*)?$/);
    await expect(this.heading).toBeVisible();
  }

  participantOption(name: string) {
    return this.page.getByRole("radio", { name });
  }

  async selectParticipant(name: string) {
    await this.participantOption(name).click({ force: true });
    await this.saveButton.click();
  }

  async addMyself(name: string) {
    await this.joinAsSomeoneNewButton.click();
    await expect(this.joinSheet).toBeVisible();
    await this.newParticipantNameField.fill(name);
    await this.joinPartyButton.click();
  }
}
