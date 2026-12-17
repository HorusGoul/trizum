import { expect, type Page } from "@playwright/test";
import { activeScreen } from "../harness/activeScreen";
import type { BrowserHarness } from "../harness/trizum.fixture";

export async function openLicenses(page: Page, harness: BrowserHarness) {
  await harness.goto("/about/third-party-licenses");
  // The pending and error screens have the same heading as the loaded page.
  const content = activeScreen(page).locator("pre").filter({ hasText: /\S/ });
  await expect(content).toBeVisible();
}
