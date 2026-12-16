import type { Page } from "@playwright/test";
import { waitForNavigationComplete } from "../harness/activeScreen";

export class ExpensePage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async expectLoaded(expenseName: string) {
    await waitForNavigationComplete(this.page, /\/party\/[^/]+\/expense\/[^/]+(?:\?.*)?$/, {
      heading: expenseName,
    });
  }
}
