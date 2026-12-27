import { expect, type Locator, type Page } from "@playwright/test";
import { activeDialog, activeScreen, waitForNavigationComplete } from "../harness/activeScreen";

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
  /** The pinned button that checks the form and opens the review sheet. */
  readonly nextButton: Locator;
  readonly confirmSheet: Locator;
  /** "Create party" in the review sheet. */
  readonly confirmCreateButton: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    this.heading = screen.getByRole("heading", { name: "Create a Party" });
    this.nameField = screen.getByRole("textbox", { name: /^Party name$/ });
    this.addDescriptionButton = screen.getByRole("button", { name: /^Description/ });
    this.currencyButton = screen.getByRole("button", { name: /^Currency/ });
    this.descriptionField = screen.getByRole("textbox", { name: /^Description$/ });
    this.creatorNameField = screen.getByRole("textbox", { name: /^Your name$/ });
    this.addFriendField = screen.getByRole("textbox", { name: /^Add a friend$/ });
    this.friendNameFields = screen.getByRole("textbox", { name: /^Friend name$/ });
    this.nextButton = screen.getByRole("button", { name: "Next", exact: true });
    this.confirmSheet = activeDialog(page, "Review party");
    this.confirmCreateButton = this.confirmSheet.getByRole("button", { name: "Create party" });
  }

  async expectLoaded() {
    await waitForNavigationComplete(this.page, /\/new(?:\?.*)?$/, { ready: this.heading });
  }

  async fillDescription(description: string) {
    await this.addDescriptionButton.click();
    await this.descriptionField.fill(description);
  }

  /** Picks a currency through the currency sheet, searching the full list for it. */
  async selectCurrency(code: string) {
    await this.currencyButton.click();

    const sheet = activeDialog(this.page, "Currency");

    await expect(sheet).toBeVisible();
    await sheet.getByRole("searchbox", { name: "Search currencies" }).fill(code);
    await sheet.getByRole("option", { name: new RegExp(`^${code} `) }).click();
    await expect(sheet).toBeHidden();
    await expect(this.currencyButton).toContainText(code);
  }

  /** Fills in the form, checks the review, and creates the party from it. */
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

    await this.next();
    await this.expectReview({ name, participants });
    await this.confirmCreateButton.click();
  }

  /** Taps "Next", which opens the review sheet only when every field is valid. */
  async next() {
    await this.nextButton.click();
  }

  /** Checks that the review sheet lists the party and its members. */
  async expectReview({ name, participants }: NewPartyDetails) {
    await expect(this.confirmSheet).toBeVisible();
    await expect(this.confirmSheet).toContainText(name);
    await expect(this.confirmSheet).toContainText(
      "Currency can't be changed later. You can update everything else in party settings.",
    );

    const members = this.confirmSheet.getByRole("list", { name: "Party members" });

    await expect(members.getByRole("listitem")).toHaveCount(participants.length);

    for (const participant of participants) {
      await expect(members).toContainText(participant);
    }
  }

  /** Taps "Next", then "Create party" in the review sheet. */
  async save() {
    await this.next();
    await expect(this.confirmSheet).toBeVisible();
    await this.confirmCreateButton.click();
  }
}
