import type { Locator } from "@playwright/test";
import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { NewTrizumPage } from "./pages/new-trizum.page";
import { PayPage } from "./pages/pay.page";

test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });

// Install the app's cached sprite before disconnecting. Playwright only supports
// service workers in Chromium.
test.beforeEach(async ({ browserName, harness, page }) => {
  if (browserName !== "chromium") return;

  await harness.gotoHome();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
});

async function expectCenteredMessage(indicator: Locator, topInset = 0) {
  const gaps = await indicator.locator("span").evaluate((status) => {
    const range = document.createRange();
    range.selectNodeContents(status);
    const content = range.getBoundingClientRect();
    const banner = status.getBoundingClientRect();

    return {
      left: content.left - banner.left,
      right: banner.right - content.right,
      top: content.top - banner.top,
      bottom: banner.bottom - content.bottom,
    };
  });

  expect(Math.abs(gaps.left - gaps.right)).toBeLessThan(2);
  expect(Math.min(gaps.left, gaps.right)).toBeGreaterThanOrEqual(12);
  expect(Math.min(gaps.top - topInset, gaps.bottom)).toBeGreaterThanOrEqual(6);
}

test("keeps one offline status through payment, expense history and Back", async ({
  context,
  harness,
  page,
}, testInfo) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoParty(partyId, "balances");
  const pay = page.getByRole("button", { name: "Pay", exact: true });
  await expect(pay).toBeVisible();
  const indicator = page.getByRole("status").filter({ hasText: /^Offline\./ });
  await expect(indicator).toBeHidden();

  await context.setOffline(true);
  await expect(indicator).toHaveText("Offline. Your changes will sync when you reconnect.");
  await expect(indicator).toBeVisible();
  // Screens and portals stay siblings of the status, with no new layout parent.
  await expect(page.locator("[data-offline] ~ [data-stack-screen]:not([inert])")).toBeVisible();
  await expect(page.locator("[data-offline] ~ [data-stack-layer]:not([inert])")).toBeAttached();
  await pay.click();
  const payment = new PayPage(page);
  await payment.expectLoaded("Pay");
  await expect(indicator).toBeVisible();
  await expectCenteredMessage(indicator);
  await testInfo.attach("Offline payment", {
    body: await page.screenshot({ animations: "disabled", scale: "css" }),
    contentType: "image/png",
  });

  await payment.completeSettlement();
  await expect(page.getByRole("heading", { name: "Paid debt to Alex" })).toBeVisible();
  await expect(indicator).toBeVisible();
  await page.getByRole("button", { name: /^Created / }).click();
  const sheet = page.getByRole("dialog", { name: "Timeline" });
  await expect(sheet).toBeVisible();
  await expect(indicator).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(indicator).toBeVisible();
  await context.setOffline(false);
  await expect(indicator).toBeHidden();
});

test("shows the Spanish status above account controls with a native top inset", async ({
  context,
  harness,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
  await harness.seedPartyList({ username: "Alex", phone: "", locale: "es" });
  await harness.gotoHome();
  await page.evaluate(() =>
    document.documentElement.style.setProperty("--safe-area-inset-top", "44px"),
  );
  await page.getByRole("link", { name: /Abre tus Grupos en otro dispositivo/ }).click();
  await expect(page.getByRole("heading", { name: "Iniciar sesión en trizum cloud" })).toBeVisible();
  const close = page.getByRole("button", { name: "Cerrar inicio de sesión" });
  await close.click({ trial: true });
  const closeTop = () => close.evaluate((element) => element.getBoundingClientRect().top);
  const initialTop = await closeTop();
  await context.setOffline(true);
  const indicator = page.getByRole("status").filter({ hasText: "Sin red." });
  await expect(indicator).toBeVisible();
  await expect(indicator).toHaveText("Sin red. Tus cambios se sincronizarán al reconectar.");
  const bottom = await indicator.evaluate((element) => element.getBoundingClientRect().bottom);
  await expectCenteredMessage(indicator, 44);
  await expect.poll(closeTop).toBeGreaterThanOrEqual(bottom);
  const singleLineTop = await closeTop();
  await testInfo.attach("Cuenta sin conexión", {
    body: await page.screenshot({ animations: "disabled", scale: "css" }),
    contentType: "image/png",
  });

  await page.setViewportSize({ width: 320, height: 720 });
  await expectCenteredMessage(indicator, 44);

  const wrapped = await indicator.evaluate((status) => {
    const icon = status.querySelector("svg")!.getBoundingClientRect();
    const banner = status.getBoundingClientRect();

    return { bottom: banner.bottom, iconCenter: icon.top + icon.height / 2 };
  });

  // A second line adds one line of text, without repeating the row padding.
  expect(wrapped.bottom - bottom).toBeCloseTo(16, 0);
  expect(wrapped.iconCenter).toBeLessThan((44 + wrapped.bottom) / 2);
  await expect.poll(closeTop).toBeGreaterThanOrEqual(wrapped.bottom);
  await close.click({ trial: true });
  await testInfo.attach("Wrapped offline status at 320 px", {
    body: await page.screenshot({ animations: "disabled", scale: "css" }),
    contentType: "image/png",
  });

  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(closeTop).toBe(singleLineTop);
  await context.setOffline(false);
  await expect(indicator).toBeHidden();
  await expect.poll(closeTop).toBe(initialTop);
  await close.click();
  await expect(close).toBeHidden();
});

test("keeps a tall sheet's drag handle below the offline status", async ({
  context,
  harness,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await harness.goto("/new");
  await page.evaluate(() =>
    document.documentElement.style.setProperty("--safe-area-inset-top", "44px"),
  );
  await new NewTrizumPage(page).currencyButton.click();
  const handle = page.locator("[data-modal-sheet-drag-handle]");
  await expect(page.locator('[data-sheet-state="open"]')).toBeVisible();
  await handle.click({ trial: true });
  await context.setOffline(true);
  const indicator = page.getByRole("status").filter({ hasText: /^Offline\./ });
  await expect(indicator).toBeVisible();
  const bottom = await indicator.evaluate((element) => element.getBoundingClientRect().bottom);
  await expect
    .poll(() => handle.evaluate((element) => element.getBoundingClientRect().top))
    .toBeGreaterThanOrEqual(bottom);
  await handle.click({ trial: true });
  await testInfo.attach("Offline currency sheet", {
    body: await page.screenshot({ animations: "disabled", scale: "css" }),
    contentType: "image/png",
  });
});
