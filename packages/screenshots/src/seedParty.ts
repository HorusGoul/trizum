import type { Locator, Page } from "playwright";
import { getMigrationData } from "./data/migration-data.ts";
import type { StoreLocale } from "./store-design.ts";

// Store captures also run against the public build, which has no E2E stack hook.
export function activeScreen(page: Page): Locator {
  return page.locator('[data-stack-screen]:not([inert], [data-stack-screen$=":parked"])');
}

export async function waitForStackSettled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const screens = document.querySelectorAll(
      '[data-stack-screen]:not([inert], [data-stack-screen$=":parked"])',
    );

    const layers = document.querySelectorAll("[data-stack-layer]:not([inert])");

    return (
      screens.length === 1 &&
      layers.length === 1 &&
      screens[0]
        .getAttribute("data-stack-screen")
        ?.startsWith(`${layers[0].getAttribute("data-stack-layer")}:`)
    );
  });
}

export async function seedScreenshotParty(page: Page, locale: StoreLocale): Promise<string> {
  await page.waitForFunction(
    () =>
      "__internal_createPartyFromMigrationData" in window &&
      "__internal_recalculatePartyBalances" in window,
  );

  return page.evaluate(async (data) => {
    // SAFETY: The PWA exposes these internal hooks for browser automation.
    const harness = window as typeof window & {
      __internal_createPartyFromMigrationData(migrationData: typeof data): Promise<string>;
      __internal_recalculatePartyBalances(partyId: string): Promise<boolean>;
    };

    const partyId = await harness.__internal_createPartyFromMigrationData(data);

    // Expense imports schedule balance calculation in the worker. Finish it before
    // navigation can terminate the worker and leave persisted balances empty.
    if (!(await harness.__internal_recalculatePartyBalances(partyId))) {
      throw new Error("Failed to calculate screenshot party balances");
    }

    return partyId;
  }, getMigrationData(locale));
}
