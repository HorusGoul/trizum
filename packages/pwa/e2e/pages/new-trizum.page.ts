import { expect, type Locator, type Page } from "@playwright/test";

interface NewPartyDetails {
  name: string;
  /** The creator first, then anyone else to add now. */
  participants: readonly [string, ...string[]];
}

export class NewTrizumPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly nameField: Locator;
  readonly addDescriptionButton: Locator;
  readonly currencyButton: Locator;
  readonly descriptionField: Locator;
  readonly creatorNameField: Locator;
  /** The empty row at the end of "Who's in?"; typing in it adds a friend. */
  readonly addFriendField: Locator;
  readonly friendNameFields: Locator;
  readonly createButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole("heading", { name: "New trizum" });
    this.nameField = page.getByRole("textbox", { name: /^Party name$/ });
    this.addDescriptionButton = page.getByRole("button", { name: /^Description/ });
    this.currencyButton = page.getByRole("button", { name: /^Currency/ });
    this.descriptionField = page.getByRole("textbox", { name: /^Description$/ });
    this.creatorNameField = page.getByRole("textbox", { name: /^Your name$/ });
    this.addFriendField = page.getByRole("textbox", { name: /^Add a friend$/ });
    this.friendNameFields = page.getByRole("textbox", { name: /^Friend name$/ });
    this.createButton = page.getByRole("button", { name: "Create party" });
  }

  async expectLoaded() {
    await expect(this.page).toHaveURL(/\/new(?:\?.*)?$/);
    await expect(this.heading).toBeVisible();
  }

  async fillDescription(description: string) {
    await this.addDescriptionButton.click();
    await this.descriptionField.fill(description);
  }

  /** Picks a currency through the currency sheet, searching the full list for it. */
  async selectCurrency(code: string) {
    await this.currencyButton.click();

    const sheet = this.page.getByRole("dialog", { name: "Currency" });

    await expect(sheet).toBeVisible();
    await sheet.getByRole("searchbox", { name: "Search currencies" }).fill(code);
    await sheet.getByRole("option", { name: new RegExp(`^${code} `) }).click();
    await expect(sheet).toBeHidden();
    await expect(this.currencyButton).toContainText(code);
  }

  async createParty({ name, participants }: NewPartyDetails) {
    const [creatorName, ...friends] = participants;

    await this.nameField.fill(name);
    await this.creatorNameField.fill(creatorName);

    // Each name typed in the add row turns it into a friend and opens a new add row below.
    for (const [index, friend] of friends.entries()) {
      await this.addFriendField.fill(friend);
      await expect(this.friendNameFields).toHaveCount(index + 1);
      await expect(this.friendNameFields.nth(index)).toHaveValue(friend);
    }

    await this.createButton.click();
  }

  async save() {
    await this.createButton.click();
  }
}
