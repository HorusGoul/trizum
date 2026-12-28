import { PartyPage } from "./pages/party.page";
import { activeDialog, activeMenu, activeScreen } from "./harness/activeScreen";
import { createSettlementPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test("compact actions dismiss before their party, restore focus and keep the selected tab", async ({
  page,
  harness,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.emulateMedia({ reducedMotion: "reduce" });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoParty(partyId, "balances");
  const screen = activeScreen(page);
  const trigger = screen.getByRole("button", { name: "Sort balances", exact: true });
  await trigger.press("Enter");
  const dialog = activeDialog(page, "Sort balances");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await expect(dialog.getByRole("option").first()).toBeFocused();
  await expect(dialog.locator("[data-pressed]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  const highest = dialog.getByRole("option", { name: "Balance, Highest First" });
  await highest.click();
  await expect(dialog).toBeHidden();
  await trigger.click();
  await expect(highest).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(screen.getByRole("tab", { name: "Balances", selected: true })).toBeVisible();
  await screen.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.locator("[data-modal-sheet-drag-handle]")).toHaveCount(0);
  await activeMenu(page).getByRole("menuitem", { name: "Leave party" }).click();
  const cancel = activeDialog(page, /Leave/).getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(trigger).toBeVisible();
});

test("desktop keeps the anchored party menu", async ({ page, harness }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoParty(partyId);
  await activeScreen(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(activeMenu(page)).toBeVisible();
  await expect(page.locator("[data-modal-sheet-drag-handle]")).toHaveCount(0);
});

test("the expense menu opens Edit and its searchable currency sheet keeps the draft", async ({
  page,
  harness,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoParty(partyId);
  await new PartyPage(page).openExpenseInLog("Cabin groceries");
  const screen = activeScreen(page);
  await expect(screen.getByRole("link", { name: "Edit", exact: true })).toBeInViewport();
  await screen.getByRole("button", { name: "Menu", exact: true }).click();
  await activeMenu(page).getByRole("menuitem", { name: "Edit", exact: true }).click();
  const title = screen.getByLabel("Title", { exact: true });
  await title.fill("New groceries");
  const currency = screen.getByRole("button", { name: /Currency$/ });
  await currency.click();
  const sheet = activeDialog(page, "Currency");
  await sheet.getByRole("searchbox").fill("USD");
  await sheet.getByRole("option", { name: /USD/ }).click();
  await expect(sheet).toBeHidden();
  await expect(currency).toContainText("USD");
  await expect(title).toHaveValue("New groceries");
  await currency.click();
  await expect(sheet.getByRole("searchbox")).toHaveValue("");
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(title).toHaveValue("New groceries");
});
