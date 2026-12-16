import { defaultParticipants, createImbalancedPartyFixture } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { HomePage } from "./pages/home.page";
import { JoinTrizumPage } from "./pages/join-trizum.page";
import { NewTrizumPage } from "./pages/new-trizum.page";

test("the local preview serves both the app and a signed-out Worker session @smoke", async ({
  request,
  baseURL,
  harness,
}) => {
  test.skip(
    Boolean(process.env.PLAYWRIGHT_BASE_URL),
    "External builds may serve static assets only.",
  );

  // An unrecognized local hostname can serve the app shell while auth returns 500.
  const session = await request.get("/api/auth/get-session", {
    headers: { Origin: new URL(baseURL!).origin },
    maxRedirects: 0,
  });

  expect(session.status()).toBe(200);
  expect(await session.json()).toBeNull();

  // An empty form reaches validation on this checkout. A different local
  // origin must be rejected before form validation. Neither creates a session.
  const local = new URL(baseURL!);
  expect(local.hostname).toMatch(/\.localhost$/);
  const other = new URL(local);
  other.hostname = "another-worktree.trizum-test.localhost";

  for (const [url, status] of [
    [local, 400],
    [other, 403],
  ] as const) {
    const form = await request.post("/api/auth/sign-in/email", {
      headers: { Origin: url.origin, Cookie: "probe=1" },
      data: {},
      maxRedirects: 0,
    });

    expect(form.status(), url.origin).toBe(status);
  }

  await harness.seedPartyList({ username: "Alex", phone: "", locale: "en", hue: 250 });
  expect(await harness.readPartyList()).toMatchObject({ username: "Alex" });
});

test.describe("Home smoke @smoke", () => {
  test("shows the empty-state actions on the home screen", async ({ page }) => {
    const homePage = new HomePage(page);

    await page.goto("/?__internal_offline_only=true");
    await homePage.expectLoaded();
  });

  test("fits the empty state in compact mobile viewports", async ({ page }) => {
    const homePage = new HomePage(page);

    const viewports = [
      { width: 375, height: 667 },
      { width: 320, height: 568 },
    ];

    await page.setViewportSize(viewports[0]);
    await page.goto("/?__internal_offline_only=true");

    for (const viewport of viewports) {
      await test.step(`${viewport.width} × ${viewport.height}`, async () => {
        await page.setViewportSize(viewport);
        await homePage.expectLoaded();
        await page.evaluate(() => document.fonts.ready);

        const { scrollHeight, viewportHeight } = await page.evaluate(() => ({
          scrollHeight: document.documentElement.scrollHeight,
          viewportHeight: window.innerHeight,
        }));

        expect(scrollHeight).toBeLessThanOrEqual(viewportHeight);
      });
    }
  });

  test("navigates to create and join flows from the home screen", async ({ page }) => {
    const homePage = new HomePage(page);
    const newTrizumPage = new NewTrizumPage(page);
    const joinTrizumPage = new JoinTrizumPage(page);

    await test.step("open the create flow from the home screen", async () => {
      await page.goto("/?__internal_offline_only=true");
      await homePage.openCreateParty();
      await newTrizumPage.expectLoaded();
    });

    await test.step("open the join flow from the home screen", async () => {
      await page.goto("/?__internal_offline_only=true");
      await homePage.openJoinParty();
      await joinTrizumPage.expectLoaded();
    });
  });

  test("reopens an existing party from the home screen", async ({ harness, page }) => {
    const homePage = new HomePage(page);

    const seededParty = await harness.joinSeededParty({
      fixture: createImbalancedPartyFixture(),
      participantName: defaultParticipants.blair.name,
    });

    await test.step("render persisted party membership on home", async () => {
      await harness.gotoHome();

      await expect(page).toHaveURL(/\/\?__internal_offline_only=true$/);
      await homePage.expectPartyVisible(/Weekend trip/);
    });

    await test.step("open the existing party card from home", async () => {
      await homePage.openParty(/Weekend trip/);

      await expect(page).toHaveURL(
        new RegExp(`/party/${seededParty.partyId}\\?tab=expenses(?:&.*)?$`),
      );
      await expect(page.getByRole("heading", { name: /Weekend trip/ })).toBeVisible();
      await expect(page.getByText("Cabin groceries")).toBeVisible();
    });
  });
});
