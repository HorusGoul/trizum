import { screenshot } from "#src/screenshot.ts";
import { activeScreen, waitForStackSettled } from "#src/seedParty.ts";
import type { Page } from "playwright";

async function waitForSelectedTabPanel(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const active = document.querySelector(
      '[data-stack-screen]:not([inert], [data-stack-screen$=":parked"])',
    );

    const selectedTab = active?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const panelId = selectedTab?.getAttribute("aria-controls");
    const selectedPanel = panelId ? document.getElementById(panelId) : null;
    const scroller = selectedPanel?.parentElement;

    if (!selectedPanel || !scroller) {
      return false;
    }

    return (
      scroller.style.scrollSnapType !== "none" &&
      Math.abs(scroller.scrollLeft - selectedPanel.offsetLeft) < 1
    );
  });
}

screenshot("balances", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();
  const screen = activeScreen(page);

  await screen
    .getByRole("tab", {
      name: /balances|balance/i,
    })
    .click();
  await screen.getByText(/how should i balance|cómo debería equilibrar/i).waitFor();
  await waitForSelectedTabPanel(page);

  await takeScreenshot();
});

screenshot("expense-log", async ({ takeScreenshot, setupParty }) => {
  await setupParty();

  await takeScreenshot();
});

async function openExpenseDetails(page: Page) {
  const screen = activeScreen(page);
  const name = /breakfast churros|churros para desayunar/i;
  await screen.getByRole("link", { name }).click();
  await page.waitForURL(/\/expense\/[^/?#]+(?:[?#]|$)/);
  await waitForStackSettled(page);
  await screen.getByRole("heading", { name }).waitFor();
}

screenshot("expense-details", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();
  await openExpenseDetails(page);
  await takeScreenshot();
});

screenshot("expense-editor", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();
  await openExpenseDetails(page);
  const screen = activeScreen(page);
  const expenseUrl = new URL(page.url());
  await page.goto(`${expenseUrl.pathname}/edit`);
  await waitForStackSettled(page);
  await screen.getByRole("textbox", { name: /^(title|título)$/i }).waitFor();

  await takeScreenshot();
});

screenshot("stats", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();
  const screen = activeScreen(page);

  const menu = page
    .getByRole("menu")
    .and(page.locator(":not([inert] *, [data-exiting], [data-exiting] *)"));

  await screen.getByRole("button", { name: /menu|menú/i }).click();
  await menu.getByRole("menuitem", { name: /stats|estadísticas/i }).click();
  await page.waitForURL(/\/stats(?:[?#]|$)/);
  await waitForStackSettled(page);
  await screen.getByRole("heading", { name: /party stats|estadísticas del grupo/i }).waitFor();
  await screen.getByText(/total spent|total gastado/i).waitFor();

  await takeScreenshot();
});

screenshot("group-members", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();
  const screen = activeScreen(page);

  const partyUrl = new URL(page.url());
  await page.goto(`${partyUrl.pathname}/who`);
  await waitForStackSettled(page);
  await screen.getByRole("radio", { name: "Modest" }).waitFor();

  await takeScreenshot();
});
