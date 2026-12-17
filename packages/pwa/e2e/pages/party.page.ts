import { expect, type Locator, type Page } from "@playwright/test";
import {
  activeMenu,
  activeScreen,
  clickAndWaitForNavigation,
  waitForNavigationComplete,
} from "../harness/activeScreen";

export const balanceCalculationTimeout = 15_000;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface SettlementAction {
  actionLabel: "Pay" | "Mark as paid";
  fromLabel: string;
  toLabel: string;
}

export class PartyPage {
  readonly page: Page;
  readonly addExpenseFab: Locator;
  readonly balancesTab: Locator;
  readonly expenseLogList: Locator;
  readonly balanceGuidanceHeading: Locator;
  readonly debtFreeMessage: Locator;
  readonly nobodyOwesYouMessage: Locator;

  constructor(page: Page) {
    this.page = page;
    const screen = activeScreen(page);
    this.addExpenseFab = screen.getByRole("button", {
      name: /Add an expense|Add or create/,
    });
    this.balancesTab = screen.getByRole("tab", { name: "Balances" });
    this.expenseLogList = screen.locator('[data-testid="expense-log-list"]');
    this.balanceGuidanceHeading = screen.getByRole("heading", {
      name: "How should I balance?",
    });
    this.debtFreeMessage = screen.getByText("You're debt free!");
    this.nobodyOwesYouMessage = screen.getByText("Nobody owes you money!");
  }

  heading(name: string | RegExp) {
    return activeScreen(this.page).getByRole("heading", { name });
  }

  expenseRow(title: string) {
    return activeScreen(this.page).getByRole("link", {
      name: new RegExp(escapeRegExp(title)),
    });
  }

  async expectLoaded(partyId: string, partyName: string) {
    await waitForNavigationComplete(this.page, new RegExp(`/party/${partyId}(?:\\?.*)?$`), {
      heading: new RegExp(escapeRegExp(partyName)),
    });
    await expect(this.addExpenseFab).toBeVisible();
  }

  async openAddExpense() {
    await this.addExpenseFab.click();

    const addExpenseMenuItem = activeMenu(this.page).getByRole("menuitem", {
      name: "Add an expense",
    });

    if (await addExpenseMenuItem.isVisible()) {
      await addExpenseMenuItem.click();
    }
  }

  async expectExpenseInLog(title: string, amountText: string) {
    const row = this.expenseRow(title);

    await expect(row).toBeVisible();
    await expect(row).toContainText(amountText);
  }

  async openExpenseInLog(title: string) {
    await clickAndWaitForNavigation(
      this.expenseRow(title),
      (url) => /^\/party\/[^/]+\/expense\/[^/]+$/.test(url.pathname),
      { heading: title },
    );
  }

  async expectVisibleExpensesInOrder(titles: string[]) {
    let previousTop = Number.NEGATIVE_INFINITY;

    for (const title of titles) {
      const row = this.expenseRow(title);
      await expect(row).toBeVisible();
      const box = await row.boundingBox();

      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThan(previousTop);
      previousTop = box!.y;
    }
  }

  async scrollExpenseLogUntilVisible(title: string, maxAttempts = 6) {
    const row = this.expenseRow(title);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (await row.isVisible()) {
        return;
      }

      await this.expenseLogList.evaluate((list) => {
        list.scrollTop = list.scrollHeight;
      });

      try {
        await expect(row).toBeVisible({ timeout: 1_500 });

        return;
      } catch {
        continue;
      }
    }

    await expect(row).toBeVisible();
  }

  async openBalances() {
    await clickAndWaitForNavigation(this.balancesTab, /\/party\/[^?]+\?tab=balances(?:&.*)?$/);
  }

  async expectSettlementActionVisible(action: SettlementAction) {
    const actionCard = this.settlementActionCard(action);

    await expect(this.balanceGuidanceHeading).toBeVisible({
      timeout: balanceCalculationTimeout,
    });
    await expect(actionCard).toBeVisible({
      timeout: balanceCalculationTimeout,
    });
    await expect(actionCard.getByRole("button", { name: action.actionLabel })).toBeVisible({
      timeout: balanceCalculationTimeout,
    });
  }

  async expectSettlementActionButtonVisible(action: SettlementAction, buttonName: string) {
    await expect(
      this.settlementActionCard(action).getByRole("button", {
        name: buttonName,
      }),
    ).toBeVisible({
      timeout: balanceCalculationTimeout,
    });
  }

  async expectSettlementActionButtonHidden(action: SettlementAction, buttonName: string) {
    await expect(
      this.settlementActionCard(action).getByRole("button", {
        name: buttonName,
      }),
    ).toHaveCount(0, {
      timeout: balanceCalculationTimeout,
    });
  }

  async openSettlementAction(action: SettlementAction) {
    await this.settlementActionCard(action)
      .getByRole("button", { name: action.actionLabel })
      .click();
  }

  async openSettlementActionButton(action: SettlementAction, buttonName: string) {
    await this.settlementActionCard(action).getByRole("button", { name: buttonName }).click();
  }

  async expectSettlementActionRemoved(action: SettlementAction) {
    await expect(this.settlementActionCard(action)).toHaveCount(0, {
      timeout: balanceCalculationTimeout,
    });
  }

  async expectFullySettled() {
    await expect(this.balanceGuidanceHeading).toHaveCount(0, {
      timeout: balanceCalculationTimeout,
    });
    await expect(this.debtFreeMessage).toBeVisible({
      timeout: balanceCalculationTimeout,
    });
    await expect(this.nobodyOwesYouMessage).toBeVisible({
      timeout: balanceCalculationTimeout,
    });
    await expect(
      activeScreen(this.page).getByRole("button", {
        name: /^(Pay|Mark as paid|Transfer to another party)$/,
      }),
    ).toHaveCount(0, {
      timeout: balanceCalculationTimeout,
    });
  }

  private settlementActionCard(action: SettlementAction) {
    const screen = activeScreen(this.page);

    return screen
      .getByTestId("balance-action-card")
      .filter({ hasText: action.fromLabel })
      .filter({ hasText: action.toLabel })
      .filter({
        // oxlint-disable-next-line trizum-e2e/screen-readiness -- Playwright evaluates has relative to each active card.
        has: this.page.getByRole("button", { name: action.actionLabel }),
      });
  }
}
