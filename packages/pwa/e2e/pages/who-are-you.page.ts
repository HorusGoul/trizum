import { expect, type Locator, type Page } from "@playwright/test";
import { activeDialog, activeScreen, waitForNavigationComplete } from "../harness/activeScreen";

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
    const screen = activeScreen(page);
    this.heading = screen.getByRole("heading", { name: "Who are you?" });
    this.saveButton = screen.getByRole("button", { name: /save|guardar/i });
    this.joinAsSomeoneNewButton = screen.getByRole("button", { name: "Join as someone new" });
    this.joinSheet = activeDialog(page, "Join as someone new");
    this.newParticipantNameField = this.joinSheet.getByRole("textbox", { name: /^Your name/ });
    this.joinPartyButton = this.joinSheet.getByRole("button", { name: "Join party" });
  }

  async expectLoaded() {
    await waitForNavigationComplete(this.page, /\/party\/[^/]+\/who(?:\?.*)?$/, {
      ready: this.heading,
    });
  }

  participantOption(name: string) {
    return activeScreen(this.page).getByRole("radio", { name });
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
