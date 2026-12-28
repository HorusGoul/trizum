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
  await next.click();
  await expect(page.getByRole("heading", { name: "Same price for now" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "A weekend for 24" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(groups).toBeVisible();
  await groups.click();
  await next.click();
  await expect(page.getByRole("heading", { name: "Same price for now" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(home.profileTab).toHaveAttribute("aria-selected", "true");
});

test("Skip from a direct replay link falls back to standalone Profile", async ({ page }) => {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Big groups" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("link", { name: "Replay onboarding" })).toBeVisible();
});

for (const { story, result, detail } of [
  { story: "Big groups", result: "You owe Maya €20", detail: "You only pay for the lodge." },
  { story: "An event", result: "You’re owed €90", detail: "Kai can pay Zoe the remaining €12." },
]) {
  test(`${story} result clears the artwork below the safe area`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--safe-area-inset-top", "44px");
      document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px");
    });
    await page.getByRole("button", { name: story, exact: true }).click();
    await page.getByRole("button", { name: result }).click();
    const heading = page.getByRole("heading", { name: result });
    await expect(heading).toBeVisible();
    // Check the SVG's own transform, independent of how the viewport fits the panorama.
    const scene = page.locator('svg[viewBox="-780 0 1950 470"] > g:last-child');

    const matrix = await scene.evaluate((node) => {
      if (!(node instanceof SVGGElement)) throw new Error("Missing panorama");
      const frame = node.ownerSVGElement?.getScreenCTM();
      const art = node.getScreenCTM();

      if (!frame || !art) throw new Error("Missing artwork coordinates");
      const transform = frame.inverse().multiply(art);

      return { x: transform.a, y: transform.d, center: 195 * transform.a + transform.e };
    });

    expect(matrix.x).toBeCloseTo(matrix.y);
    expect(matrix.center).toBeCloseTo(195);
    // The final scene reserves the upper half of the panorama for the total.
    const progress = page.getByRole("navigation", { name: "Story progress" });
    const midpoint = (await progress.evaluate((node) => node.getBoundingClientRect().top)) / 2;
    expect(
      await heading.evaluate((node) => node.getBoundingClientRect().bottom),
    ).toBeLessThanOrEqual(midpoint);

    await page.setViewportSize({ width: 320, height: 568 });
    const create = page.getByRole("button", { name: "Create a Party", exact: true });
    const caption = page.getByText(detail);
    await expect(caption).toBeVisible();
    // WebKit can reflow the compact caption between the two measurements.
    await expect
      .poll(async () => {
        const bottom = await caption.evaluate((node) => node.getBoundingClientRect().bottom);
        const top = await create.evaluate((node) => node.getBoundingClientRect().top);

        return top - bottom;
      })
      .toBeGreaterThanOrEqual(0);
    await page.getByRole("button", { name: "Join a party" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("Join and Sign in preserve the story behind the dialog", async ({ page }) => {
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
  await page.goto("/");
  await page.getByRole("button", { name: "Eating out" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const heading = page.getByRole("heading", { name: "Three head home" });

  for (const name of ["Join a party", "Sign in"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText("Three head home", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(heading).toBeVisible();
  }

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Dinner for five" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Eating out" })).toBeVisible();
});

test("dinner requires an answer and carries an editable preset into creation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Eating out" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.mouse.move(320, 300);
  await page.mouse.down();
  await page.mouse.move(60, 300, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "My treat" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Just you and Ava" })).toBeDisabled();
  await page.getByRole("button", { name: "Split with Ava" }).click();
  await page.getByRole("button", { name: "See who owes what" }).click();
  await page.getByRole("button", { name: "Create a Party" }).click();
  const name = page.getByRole("textbox", { name: "Party name", exact: true });
  await expect(name).toHaveValue("Dinner");
  await name.fill("Sunday");
  await expect(name).toHaveValue("Sunday");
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
