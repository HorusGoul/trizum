import { generateAutomergeUrl } from "@automerge/automerge-repo/slim";
import { expect, test } from "./harness/trizum.fixture";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: "reduce",
});

for (const { path, action, value } of [
  { path: "/join", action: "Join", value: generateAutomergeUrl().slice("automerge:".length) },
  { path: "/migrate/tricount", action: "Preview party", value: "weekend123" },
]) {
  test(`keeps ${action} above the software keyboard`, async ({ page, harness }) => {
    // Desktop engines don't open an IME. Model the visual viewport resize
    // that WebKit delivers while the layout viewport stays full height.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "virtualKeyboard", { value: undefined });
    });
    await harness.goto(path);
    const field = page.getByRole("textbox");
    const submit = page.getByRole("button", { name: action, exact: true });
    await field.fill(value);
    await expect(submit).toBeEnabled();
    const bottom = () => submit.evaluate((button) => button.getBoundingClientRect().bottom);
    const restingBottom = await bottom();

    for (const height of [500, 372, 844]) {
      await page.evaluate((height) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, "height", { configurable: true, value: height });
        viewport.dispatchEvent(new Event("resize"));
      }, height);

      await expect.poll(bottom).toBeLessThanOrEqual(height);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(value);
      await submit.tap({ trial: true });
    }

    await expect.poll(bottom).toBeCloseTo(restingBottom, 0);
  });
}
