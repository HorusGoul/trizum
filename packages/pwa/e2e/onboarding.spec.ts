import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { HomePage } from "./pages/home.page";

test("an existing empty profile gets one introduction and can replay it", async ({
  page,
  harness,
}) => {
  await harness.seedPartyList({ username: "Alex", phone: "", locale: "en", hue: 250 });
  await page.goto("/");
  await page.getByRole("button", { name: "Eating out" }).click();
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await next.click();
  await next.click();
  await page.getByRole("button", { name: "My treat" }).click();
  await page.getByRole("button", { name: "See who owes what" }).click();
  await expect(page.getByRole("heading", { name: "Ava owes you €20" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  const home = new HomePage(page);
  await home.expectLoaded();
  await page.reload();
  await home.expectLoaded();
  await home.profileTab.click();
  await page.getByRole("link", { name: "Replay onboarding" }).click();
  await page.getByRole("button", { name: "Big groups" }).click();
  await expect(page.getByRole("heading", { name: "A weekend for 24" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(home.profileTab).toHaveAttribute("aria-selected", "true");
});

test("first launch hands off to Join without showing the tour on return", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Join a group" }).click();
  await expect(page.getByRole("dialog", { name: "Join a party" })).toBeVisible();
  await page.goBack();
  await new HomePage(page).expectLoaded();
});

test("an archived-only profile keeps its archive and ignores the open-last shortcut", async ({
  page,
  harness,
}) => {
  const [archived] = await harness.seedParties([createImbalancedPartyFixture()]);
  await harness.seedPartyList({
    parties: { [archived.partyId]: true },
    archivedParties: { [archived.partyId]: true },
    participantInParties: { [archived.partyId]: defaultParticipants.alex.id },
    lastOpenedPartyId: archived.partyId,
    openLastPartyOnLaunch: true,
  });
  await page.goto("/");
  await expect(new HomePage(page).archivedPartiesLink).toBeVisible();
});
