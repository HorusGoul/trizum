import { screenshot } from "#src/screenshot.ts";
import type { Page } from "playwright";

async function waitForSelectedTabPanel(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const selectedTab = document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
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

  await page
    .getByRole("tab", {
      name: /balances|balance/i,
    })
    .click();
  await page.getByText(/how should i balance|cómo debería equilibrar/i).waitFor();
  await waitForSelectedTabPanel(page);

  await takeScreenshot();
});

screenshot("expense-log", async ({ takeScreenshot, setupParty }) => {
  await setupParty();

  await takeScreenshot();
});

screenshot("expense-details", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();

  await page
    .getByRole("link", {
      name: /breakfast churros|churros para desayunar/i,
    })
    .click();

  await page
    .getByRole("heading", {
      name: /breakfast churros|churros para desayunar/i,
    })
    .waitFor({
      state: "visible",
    });

  await takeScreenshot();
});

screenshot("expense-editor", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();

  await page
    .getByRole("link", {
      name: /breakfast churros|churros para desayunar/i,
    })
    .click();
  // The party page stays mounted during the stack transition, so its heading
  // can coexist with the expense heading; wait for the expense route itself.
  await page.waitForURL(/\/expense\/[^/?#]+(?:[?#]|$)/);
  await page
    .getByRole("heading", {
      name: /breakfast churros|churros para desayunar/i,
    })
    .waitFor({
      state: "visible",
    });

  const expenseUrl = new URL(page.url());
  await page.goto(`${expenseUrl.pathname}/edit`);
  await page.getByRole("textbox", { name: /^(title|título)$/i }).waitFor();

  await takeScreenshot();
});

screenshot("stats", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();

  await page.getByRole("button", { name: /menu|menú/i }).click();
  await page.getByRole("menuitem", { name: /stats|estadísticas/i }).click();
  await page.getByRole("heading", { name: /party stats|estadísticas del grupo/i }).waitFor();
  await page.getByText(/total spent|total gastado/i).waitFor();

  await takeScreenshot();
});

screenshot("group-members", async ({ page, takeScreenshot, setupParty }) => {
  await setupParty();

  const partyUrl = new URL(page.url());
  await page.goto(`${partyUrl.pathname}/who`);
  await page.getByRole("radio", { name: "Modest" }).waitFor();

  await takeScreenshot();
});
