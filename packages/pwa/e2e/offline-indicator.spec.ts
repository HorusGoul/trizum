import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { NewTrizumPage } from "./pages/new-trizum.page";
import { PayPage } from "./pages/pay.page";

test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 } });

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
  const indicator = page.getByRole("status").filter({ hasText: /^Offline$/ });
  await expect(indicator).toBeHidden();

  await context.setOffline(true);
  await expect(indicator).toBeVisible();
  // Screens and portals stay siblings of the status, with no new layout parent.
  await expect(page.locator("[data-offline] ~ [data-stack-screen]:not([inert])")).toBeVisible();
  await expect(page.locator("[data-offline] ~ [data-stack-layer]:not([inert])")).toBeAttached();
  await pay.click();
  const payment = new PayPage(page);
  await payment.expectLoaded("Pay");
  await expect(indicator).toBeVisible();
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
  const indicator = page.getByRole("status").filter({ hasText: "Sin conexión" });
  await expect(indicator).toBeVisible();
  const bottom = await indicator.evaluate((element) => element.getBoundingClientRect().bottom);
  expect(bottom).toBeGreaterThan(44);
  await expect.poll(closeTop).toBeGreaterThanOrEqual(bottom);
  await testInfo.attach("Cuenta sin conexión", {
    body: await page.screenshot({ animations: "disabled", scale: "css" }),
    contentType: "image/png",
  });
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
  await page.setViewportSize({ width: 320, height: 410 });
  await harness.goto("/new");
  await page.evaluate(() =>
    document.documentElement.style.setProperty("--safe-area-inset-top", "44px"),
  );
  await new NewTrizumPage(page).currencyButton.click();
  const handle = page.locator("[data-modal-sheet-drag-handle]");
  await expect(page.locator('[data-sheet-state="open"]')).toBeVisible();
  await handle.click({ trial: true });
  await context.setOffline(true);
  const indicator = page.getByRole("status").filter({ hasText: /^Offline$/ });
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

for (const viewport of [
  { width: 320, height: 410, inset: 44 },
  { width: 812, height: 375, inset: 0 },
]) {
  test(`keeps the calculator usable below the offline status at ${viewport.width} × ${viewport.height}`, async ({
    context,
    harness,
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    const { partyId } = await harness.seedJoinedParty({
      fixture: createSettlementPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.seedPartyList({
      username: "Blair",
      phone: "",
      locale: "es",
      parties: { [partyId]: true },
      participantInParties: { [partyId]: defaultParticipants.blair.id },
    });
    await harness.goto(`/party/${partyId}/add`);
    await page.evaluate(
      (inset) => document.documentElement.style.setProperty("--safe-area-inset-top", `${inset}px`),
      viewport.inset,
    );
    const amount = page.getByLabel("Cantidad", { exact: true });
    await amount.click();
    const calculator = page.getByRole("application", { name: "Calculadora" });
    await calculator.getByRole("button", { name: "7", exact: true }).click();

    await context.setOffline(true);
    const indicator = page.getByRole("status").filter({ hasText: "Sin conexión" });
    await expect(indicator).toBeVisible();
    const bottom = await indicator.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(bottom).toBeGreaterThan(viewport.inset);
    await expect
      .poll(() => calculator.evaluate((element) => element.getBoundingClientRect().top))
      .toBeGreaterThanOrEqual(bottom);
    const equals = calculator.getByRole("button", { name: "Calcular resultado" });
    await equals.scrollIntoViewIfNeeded();
    await expect(equals).toBeInViewport({ ratio: 0.95 });
    await testInfo.attach("Offline calculator", {
      body: await page.screenshot({ animations: "disabled", scale: "css" }),
      contentType: "image/png",
    });
    await equals.click();
    await expect(calculator).toBeHidden();
    await expect(amount).toHaveValue(/^7/);
  });
}
