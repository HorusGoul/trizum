import { expect, type Page } from "@playwright/test";

/** Call after the destination is ready. Save only an image that repeated unchanged. */
export async function stableScreenshot(page: Page, mode: "viewport" | "full" = "full") {
  await page.evaluate(() => document.fonts.ready);

  const capture = () =>
    page.screenshot({
      animations: "disabled",
      caret: "hide",
      fullPage: mode === "full",
      scale: mode === "full" ? "css" : "device",
    });

  let previous = await capture();

  await expect
    .poll(
      async () => {
        const next = await capture();
        const stable = next.equals(previous);
        previous = next;

        return stable;
      },
      { intervals: [100], timeout: 10_000, message: "Waiting for two identical screenshots" },
    )
    .toBe(true);

  return previous;
}
