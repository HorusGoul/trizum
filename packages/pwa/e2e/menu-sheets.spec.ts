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
  const trigger = screen.getByRole("button", { name: "Menu", exact: true });
  await trigger.press("Enter");
  const dialog = activeDialog(page, "Menu");
  await expect(dialog.getByRole("menuitem").first()).toBeVisible();
  await expect(dialog.getByRole("menuitem").first()).toBeFocused();
  await expect(dialog.locator("[data-pressed]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(screen.getByRole("tab", { name: "Balances", selected: true })).toBeVisible();
  await trigger.click();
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
