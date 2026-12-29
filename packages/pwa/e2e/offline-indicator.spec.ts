import type { Locator } from "@playwright/test";
import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { NewTrizumPage } from "./pages/new-trizum.page";
import { PartyPage } from "./pages/party.page";
import { PayPage } from "./pages/pay.page";

test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 } });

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
  const party = new PartyPage(page);

  const action = {
    actionLabel: "Pay" as const,
    fromLabel: `${defaultParticipants.blair.name} (me)`,
    toLabel: defaultParticipants.alex.name,
  };

  await party.expectSettlementActionVisible(action);
  const indicator = page.getByRole("status").filter({ hasText: /^Offline\./ });
  await expect(indicator).toBeHidden();

  await context.setOffline(true);
  await expect(indicator).toHaveText("Offline. Your changes will sync when you reconnect.");
  await expect(indicator).toBeVisible();
  // Screens and portals stay siblings of the status, with no new layout parent.
  await expect(page.locator("[data-offline] ~ [data-stack-screen]:not([inert])")).toBeVisible();
  await expect(page.locator("[data-offline] ~ [data-stack-layer]:not([inert])")).toBeAttached();
  await party.openSettlementAction(action);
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
  await page
    .getByRole("tabpanel", { name: "Grupos" })
    .getByRole("link", { name: "Iniciar sesión", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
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

  const narrowBottom = await indicator.evaluate((status) => status.getBoundingClientRect().bottom);
  // Depending on the font and scrollbar width, the message can wrap to a second line.
  expect(narrowBottom - bottom).toBeLessThanOrEqual(16);
  await expect.poll(closeTop).toBeGreaterThanOrEqual(narrowBottom);
  await close.click({ trial: true });
  await testInfo.attach("Offline status at 320 px", {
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
