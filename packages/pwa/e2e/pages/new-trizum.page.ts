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
  readonly descriptionField: Locator;
  readonly creatorNameField: Locator;
  readonly friendNameField: Locator;
  readonly addFriendButton: Locator;
  readonly addedPeople: Locator;
  readonly createButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole("heading", { name: "New trizum" });
    this.nameField = page.getByRole("textbox", { name: /^Party name$/ });
    this.addDescriptionButton = page.getByRole("button", { name: "Add a description" });
    this.descriptionField = page.getByRole("textbox", { name: /^Description$/ });
    this.creatorNameField = page.getByRole("textbox", { name: /^Your name$/ });
    this.friendNameField = page.getByRole("textbox", { name: /^Add a friend$/ });
    this.addFriendButton = page.getByRole("button", { name: "Add friend" });
    this.addedPeople = page
      .getByRole("list", { name: "People in this party" })
      .getByRole("listitem");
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

  async createParty({ name, participants }: NewPartyDetails) {
    const [creatorName, ...friends] = participants;

    await this.nameField.fill(name);
    await this.creatorNameField.fill(creatorName);

    for (const [index, friend] of friends.entries()) {
      await this.friendNameField.fill(friend);
      await this.addFriendButton.click();
      await expect(this.addedPeople).toHaveCount(index + 1);
    }

    await this.createButton.click();
  }

  async save() {
    await this.createButton.click();
  }
}
