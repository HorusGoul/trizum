import { expect, type Locator, type Page } from "@playwright/test";
import {
  activeDialog,
  activeMenu,
  activeScreen,
  clickAndWaitForNavigation,
  waitForNavigationComplete,
} from "../harness/activeScreen";

export class ExpenseDetailPage {
  readonly page: Page;
  readonly backButton: Locator;
  readonly menuButton: Locator;
  readonly editMenuItem: Locator;
  readonly deleteMenuItem: Locator;
  readonly deleteDialog: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    const menu = activeMenu(page);
    this.backButton = screen.getByRole("button", { name: "Go Back" });
    this.menuButton = screen.getByRole("button", { name: "Menu" });
    this.editMenuItem = menu.getByRole("menuitem", { name: "Edit" });
    this.deleteMenuItem = menu.getByRole("menuitem", { name: "Delete" });
    this.deleteDialog = activeDialog(page, "Delete expense");
  }

  heading(title: string) {
    return activeScreen(this.page).getByRole("heading", { name: title });
  }

  async expectLoaded(partyId: string, title: string, amountText: string) {
    await waitForNavigationComplete(
      this.page,
      new RegExp(`/party/${partyId}/expense/[^/?#]+(?:\\?.*)?$`),
      { ready: this.heading(title) },
    );
    await expect(activeScreen(this.page).getByText(amountText, { exact: false })).toBeVisible();
  }

  async goBack() {
    await this.backButton.click();
  }

  async openEdit() {
    await this.menuButton.click();
    await clickAndWaitForNavigation(
      this.editMenuItem,
      `${new URL(this.page.url()).pathname}/edit`,
      {
        ready: activeScreen(this.page).getByLabel("Title"),
      },
    );
  }

  async openDeleteConfirmation() {
    await this.menuButton.click();
    await this.deleteMenuItem.click();
    await expect(this.deleteDialog).toBeVisible();
    await expect(this.deleteDialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  }

  async cancelDelete() {
    await this.deleteDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(this.deleteDialog).toBeHidden();
  }

  async confirmDelete() {
    await this.deleteDialog.getByRole("button", { name: "Delete expense" }).click();
  }
}
