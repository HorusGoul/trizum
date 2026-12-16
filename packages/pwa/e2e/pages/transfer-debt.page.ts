import { expect, type Locator, type Page } from "@playwright/test";
import { activeScreen, waitForNavigationComplete } from "../harness/activeScreen";

export class TransferDebtPage {
  readonly page: Page;
  readonly partyStep: Locator;
  readonly participantStep: Locator;
  readonly confirmationStep: Locator;
  readonly confirmTransferButton: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    this.partyStep = screen.getByRole("region", {
      name: "Choose a destination party",
    });
    this.participantStep = screen.getByRole("region", {
      name: "Choose who receives it",
    });
    this.confirmationStep = screen.getByRole("region", {
      name: "Confirm transfer",
    });
    this.confirmTransferButton = screen.getByRole("button", {
      name: "Confirm transfer",
    });
  }

  async expectLoaded() {
    await waitForNavigationComplete(this.page, /\/party\/[^/]+\/transfer-debt\?.+/, {
      heading: /^(Confirm transfer|Transfer debt)$/,
    });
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

  async expectParticipantStep() {
    await expect(this.participantStep).toBeVisible();
    await expect(this.partyStep).toBeHidden();
    await expect(activeScreen(this.page).getByText("Choose who receives it")).toBeVisible();
  }

  async expectConfirmationStep() {
    await expect(this.confirmationStep).toBeVisible();
    await expect(this.partyStep).toBeHidden();
    await expect(this.participantStep).toBeHidden();
    await expect(activeScreen(this.page).getByText("Moved to")).toBeVisible();
  }

  async expectRecommendedParticipant(participantName: string) {
    const participantRow = this.participantStep.locator("button").first();

    await expect(participantRow).toContainText(participantName);
    await expect(participantRow.getByLabel("Recommended match")).toBeVisible();
  }

  async chooseParticipant(participantName: string) {
    await this.participantStep
      .locator("button")
      .filter({ hasText: participantName })
      .first()
      .click();
    await expect(this.confirmationStep).toBeVisible();
  }

  async completeTransfer() {
    await this.expectConfirmationStep();
    await this.confirmTransferButton.click();
  }
}
