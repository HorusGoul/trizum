import type { Page } from "@playwright/test";
import { activeDialog, activeScreen } from "./harness/activeScreen";
import { expect, test } from "./harness/trizum.fixture";

// Keep reloads on the preview origin regardless of which spec imports the
// shared fixture first. The offline PWA journey exercises the real worker.
test.use({ serviceWorkers: "block" });

function appearance(page: Page) {
  return activeScreen(page).getByRole("button", { name: /Appearance/ });
}

async function expectScheme(page: Page, scheme: "light" | "dark") {
  await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    "content",
    scheme === "dark" ? "#000000" : "#fafafa",
  );
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
    .toBe(scheme === "dark");
}

async function choose(page: Page, value: string) {
  await appearance(page).click();
  await page.getByRole("option", { name: value, exact: true }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(appearance(page)).toContainText(value);
}

test("standalone Appearance follows the system only in Automatic and persists offline", async ({
  page,
  harness,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await harness.goto("/settings");
  const trigger = appearance(page);
  await expect(trigger).toContainText("Automatic");
  await expectScheme(page, "dark");
  await trigger.press("Enter");
  const list = page.getByRole("listbox", { name: /Appearance/ });
  await expect(list.getByRole("option")).toHaveText(["Automatic", "Light", "Dark"]);
  await expect(list.getByRole("option", { selected: true })).toHaveText("Automatic");
  await expect(activeDialog(page)).toHaveAttribute("data-placement", /top|bottom/);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  for (const scheme of ["light", "dark"] as const) {
    const name = scheme === "light" ? "Light" : "Dark";
    await page.context().setOffline(true);
    await choose(page, name);
    await expectScheme(page, scheme);
    await page.emulateMedia({ colorScheme: scheme });
    await page.emulateMedia({ colorScheme: scheme === "light" ? "dark" : "light" });
    await expectScheme(page, scheme);
    await page.context().setOffline(false);
    await page.reload();
    await expect(trigger).toContainText(name);
    await expectScheme(page, scheme);
    await trigger.press("Enter");
    await expect(list.getByRole("option", { selected: true })).toHaveText(name);
    await page.keyboard.press("Escape");
  }

  await choose(page, "Automatic");
  await expectScheme(page, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectScheme(page, "dark");
  await page.reload();
  await expect(trigger).toContainText("Automatic");
});

test("open Settings tabs follow the latest choice in either tab", async ({ page, harness }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await harness.goto("/settings");
  const other = await page.context().newPage();
  await other.emulateMedia({ colorScheme: "light" });
  await other.goto(page.url());
  await expect(appearance(other)).toContainText("Automatic");

  await choose(page, "Dark");
  await expect(appearance(other)).toContainText("Dark");
  await expectScheme(other, "dark");

  await choose(other, "Automatic");
  await expect(appearance(page)).toContainText("Automatic");
  await expectScheme(page, "light");
  await other.reload();
  await expect(appearance(other)).toContainText("Automatic");
});

test.describe("phone", () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
  });
  test("Home Profile restores focus and dismisses Appearance with Back", async ({
    page,
    harness,
  }) => {
    await harness.gotoHome();
    await activeScreen(page).getByRole("tab", { name: "Profile" }).tap();
    const trigger = appearance(page);
    await trigger.tap();
    const sheet = activeDialog(page, "Appearance");
    await expect(sheet.getByRole("option", { selected: true })).toHaveText("Automatic");
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    await choose(page, "Dark");
    await expectScheme(page, "dark");
    await choose(page, "Light");
    await expectScheme(page, "light");
    await choose(page, "Automatic");
    await page.emulateMedia({ colorScheme: "dark" });
    await expectScheme(page, "dark");
    await expect(trigger).toContainText("Automatic");
  });
});

test("blocked preference storage keeps the choice for this session", async ({ page, harness }) => {
  await page.addInitScript(() => {
    const getItem = localStorage.getItem.bind(localStorage);
    const setItem = localStorage.setItem.bind(localStorage);
    Object.defineProperty(window, "localStorage", {
      value: {
        getItem(name: string) {
          if (name === "trizum.appearance") throw new DOMException("Blocked", "SecurityError");

          return getItem(name);
        },
        setItem(name: string, value: string) {
          if (name === "trizum.appearance") throw new DOMException("Blocked", "SecurityError");
          setItem(name, value);
        },
        removeItem: localStorage.removeItem.bind(localStorage),
      },
    });
  });
  await page.emulateMedia({ colorScheme: "light" });
  await harness.goto("/settings");
  await expect(appearance(page)).toContainText("Automatic");
  await choose(page, "Dark");
  await expectScheme(page, "dark");
});

for (const [saved, system, expected] of [
  ["invalid", "dark", "dark"],
  ["light", "dark", "light"],
  ["dark", "light", "dark"],
] as const) {
  test(`cold start with ${saved} resolves before the app loads`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("trizum.appearance", value), saved);
    await page.emulateMedia({ colorScheme: system });
    await page.route("**/*", (route) =>
      route.request().resourceType() === "script" ? route.abort() : route.continue(),
    );
    await page.goto("/settings");
    await expectScheme(page, expected);
  });
}
