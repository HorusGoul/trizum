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
  const groups = page.getByRole("button", { name: "Big groups" });
  await groups.click();
  await expect(groups).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "A weekend for 24" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(groups).toBeVisible();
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

test("dragging back can reverse, commit one step, then reveal the chooser", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Eating out" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const slides = page.getByRole("navigation", { name: "Story progress" }).getByRole("button");
  const art = page.getByRole("main");
  const bounds = await art.boundingBox();

  if (!bounds) throw new Error("Missing story illustration");
  const x = bounds.x + bounds.width * 0.3;
  const y = bounds.y + bounds.height * 0.3;

  const drag = async () => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + bounds.width * 0.4, y, { steps: 6 });
  };

  await expect(slides.nth(1)).toHaveAttribute("aria-current", "step");
  await drag();
  await page.mouse.move(x + 4, y, { steps: 6 });
  await page.mouse.up();
  await expect(slides.nth(1)).toHaveAttribute("aria-current", "step");
  await drag();
  await page.mouse.up();
  await expect(slides.first()).toHaveAttribute("aria-current", "step");
  await drag();
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Eating out" })).toBeVisible();
});
