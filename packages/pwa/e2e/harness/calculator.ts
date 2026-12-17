import { expect, type Locator } from "@playwright/test";
import { activeOverlay } from "./activeScreen";

/**
 * Replaces a calculator field's value the way a person does: open the calculator from the field,
 * type over the selected amount, and press Enter to commit and close it. It returns once the close
 * has also left the URL, so the next action is not undone by its history step.
 */
export async function enterCalculatorValue(field: Locator, value: string) {
  const page = field.page();
  const calculator = activeOverlay(page, "application", "Calculator");

  await field.click();
  await expect(calculator).toBeVisible();
  await page.keyboard.type(value);
  await page.keyboard.press("Enter");
  await expect(calculator).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]calculator=/);
}
