import { expect, type Locator, type Page } from "@playwright/test";
import { activeScreen, waitForNavigationComplete } from "../harness/activeScreen";
import { enterCalculatorValue } from "../harness/calculator";

export class ExpenseEditorPage {
  readonly page: Page;
  readonly addHeading: Locator;
  readonly titleField: Locator;
  readonly amountField: Locator;
  readonly saveButton: Locator;
  readonly backButton: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    this.addHeading = screen.getByRole("heading", { name: "New expense" });
    this.titleField = screen.getByLabel("Title");
    this.amountField = screen.getByLabel("Amount", { exact: true });
    this.saveButton = screen.getByRole("button", { name: "Save" });
    this.backButton = screen.getByRole("button", { name: "Go Back" });
  }

  participantCheckbox(name: string) {
    return activeScreen(this.page).getByRole("checkbox", { name });
  }

  async expectLoaded() {
    await waitForNavigationComplete(this.page, /\/party\/.+\/add(?:\?.*)?$/, {
      ready: this.addHeading,
    });
  }

  async expectEditLoaded(partyId: string, expenseTitle: string) {
    await waitForNavigationComplete(
      this.page,
      new RegExp(`/party/${partyId}/expense/[^/?#]+/edit(?:\\?.*)?$`),
      { heading: `Editing ${expenseTitle}` },
    );
  }

  async fillTitle(title: string) {
    await this.titleField.fill(title);
  }

  async fillAmount(amount: number) {
    await enterCalculatorValue(this.amountField, amount.toFixed(2));
  }

  async setParticipantIncluded(name: string, included: boolean) {
    const checkbox = this.participantCheckbox(name);
    const isSelected = await checkbox.isChecked();

    if (isSelected !== included) {
      await checkbox.setChecked(included, { force: true });
    }

    if (included) {
      await expect(checkbox).toBeChecked();

      return;
    }

    await expect(checkbox).not.toBeChecked();
  }

  async save() {
    await this.saveButton.click();
  }

  async goBack() {
    await this.backButton.click();
  }
}
