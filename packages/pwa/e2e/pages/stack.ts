import type { Locator, Page } from "@playwright/test";

/**
 * The screen the user is on. On a wide window the screens it was reached through are shown
 * beside it, with their own headers, Back buttons and menus.
 */
export function currentScreen(page: Page): Locator {
  return page.locator('[data-stack-screen$=":flow"]');
}

/** The party screen on show, whether it is the current screen or a pane beside it. */
export function partyScreen(page: Page): Locator {
  return page
    .locator("[data-stack-screen]")
    .filter({ has: page.getByRole("tab", { name: "Balances" }) })
    .filter({ visible: true });
}
