import { expect, type Locator, type Page } from "@playwright/test";
import {
  activeScreen,
  clickAndWaitForNavigation,
  waitForStackSettled,
} from "../harness/activeScreen";

export class HomePage {
  readonly page: Page;
  readonly welcomeHeading: Locator;
  readonly createPartyLink: Locator;
  readonly cloudSyncLink: Locator;
  readonly joinPartyLink: Locator;
  readonly migrateFromTricountLink: Locator;
  readonly profileTab: Locator;
  readonly partiesTab: Locator;
  readonly archivedPartiesLink: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    this.welcomeHeading = screen.getByRole("heading", {
      name: "Split expenses, stay even.",
    });
    this.createPartyLink = screen.getByRole("link", {
      name: "Create a Party",
    });
    this.cloudSyncLink = screen
      .getByRole("tabpanel", { name: "Parties" })
      .getByRole("link", { name: /^(Sign in|Account)$/ });
    this.joinPartyLink = screen.getByRole("link", {
      name: "Join a party",
      exact: true,
    });
    this.migrateFromTricountLink = screen.getByRole("link", {
      name: "Import from Tricount",
    });
    this.partiesTab = screen.getByRole("tab", { name: "Parties" });
    this.profileTab = screen.getByRole("tab", { name: "Profile" });
    this.archivedPartiesLink = screen.getByRole("link", {
      name: /Archived parties/i,
    });
  }

  async goto() {
    await this.page.goto("/");
    await waitForStackSettled(this.page);
  }

  async expectLoaded() {
    await expect(this.welcomeHeading).toBeVisible();
    await expect(this.createPartyLink).toBeVisible();
    await expect(this.cloudSyncLink).toBeVisible();
    await expect(this.joinPartyLink).toBeVisible();
    const joinHint = "Use an invite link, QR code, or party code.";
    await expect(activeScreen(this.page).getByText(joinHint)).toBeVisible();
    await expect(this.joinPartyLink).toHaveAccessibleDescription(joinHint);
    await expect(this.migrateFromTricountLink).toBeVisible();
  }

  async openCreateParty() {
    await clickAndWaitForNavigation(this.createPartyLink, "/new");
  }

  async openJoinParty() {
    await clickAndWaitForNavigation(this.joinPartyLink, "/join");
  }

  async openCloudSync() {
    await clickAndWaitForNavigation(this.cloudSyncLink, "/settings/cloud-sync");
  }

  async openArchivedParties() {
    await clickAndWaitForNavigation(this.archivedPartiesLink, "/archived");
  }

  partyLink(name: string | RegExp) {
    return activeScreen(this.page).getByRole("link", { name });
  }

  /** The cards on the active screen, excluding any retained inert screens underneath. */
  get partyCards() {
    return activeScreen(this.page).locator('[data-testid="party-list-card"]');
  }

  partyCard(name: string | RegExp) {
    return this.partyCards.filter({ hasText: name });
  }

  async expectPartyVisible(name: string | RegExp) {
    await expect(this.partyCard(name)).toBeVisible();
  }

  async openParty(name: string | RegExp) {
    await this.partyCard(name).click();
  }
}
