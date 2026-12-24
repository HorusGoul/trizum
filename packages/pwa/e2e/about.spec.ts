import { activeScreen, clickAndWaitForNavigation } from "./harness/activeScreen";
import { expect, test } from "./harness/trizum.fixture";

test.use({ viewport: { width: 320, height: 540 }, hasTouch: true, reducedMotion: "reduce" });

test("About restores Profile and the legal links on repeated visits", async ({ harness, page }) => {
  await harness.gotoHome();
  const screen = activeScreen(page);
  const panel = screen.getByRole("tabpanel", { name: "Profile" });
  const back = screen.getByRole("button", { name: "Go Back" });
  await screen.getByRole("tab", { name: "Profile" }).click();
  await expect(panel).toBeInViewport();
  await panel.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  const offset = await panel.evaluate((node) => node.scrollTop);
  expect(offset).toBeGreaterThan(0);

  for (const path of ["/terms", "/privacy-policy"]) {
    await clickAndWaitForNavigation(panel.getByRole("link", { name: "About trizum" }), "/about");
    const link = screen.locator(`a[href="${path}"]`);
    await link.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const top = await page.evaluate(() => window.scrollY);
    expect(top).toBeGreaterThan(0);
    await clickAndWaitForNavigation(link, path);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(back).toBeInViewport();
    await clickAndWaitForNavigation(back, "/about");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
    await clickAndWaitForNavigation(back, "/");
    await expect(panel).toBeInViewport();
    await expect(panel).toHaveJSProperty("scrollTop", offset);
  }
});

test("Support exposes contact destinations and keeps the open answer after Back", async ({
  harness,
  page,
}) => {
  await harness.goto("/about");
  const screen = activeScreen(page);
  await clickAndWaitForNavigation(screen.getByRole("link", { name: "Support" }), "/support");
  await expect(screen.getByRole("link", { name: /Email Support/ })).toHaveAttribute(
    "href",
    "mailto:contact@trizum.app",
  );
  await expect(screen.getByRole("link", { name: /Bug Reports/ })).toHaveAttribute(
    "href",
    "https://github.com/HorusGoul/trizum/issues",
  );
  await expect(screen.getByRole("link", { name: /Feature Requests/ })).toHaveAttribute(
    "href",
    "https://github.com/HorusGoul/trizum/issues/new",
  );
  await screen.getByText("Is my data secure?").press("Enter");
  const answer = screen.getByText(/Your data is stored locally/);
  await expect(answer).toBeVisible();
  await clickAndWaitForNavigation(
    screen.getByRole("link", { name: "Privacy Policy" }),
    "/privacy-policy",
  );
  await clickAndWaitForNavigation(screen.getByRole("button", { name: "Go Back" }), "/support");
  await expect(answer).toBeVisible();
});

test("standalone Profile keeps its scroll position after reading licenses", async ({
  harness,
  page,
}) => {
  await harness.goto("/settings");
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  const screen = activeScreen(page);
  const about = screen.getByRole("link", { name: "About trizum" });
  await about.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const top = await about.evaluate((node) => node.getBoundingClientRect().top);
  await clickAndWaitForNavigation(about, "/about");
  await clickAndWaitForNavigation(
    screen.getByRole("link", { name: "Third-Party Licenses" }),
    "/about/third-party-licenses",
  );
  await expect(screen.locator("pre")).toHaveText(/\S/);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const back = screen.getByRole("button", { name: "Go Back" });
  await expect(back).toBeInViewport();
  await clickAndWaitForNavigation(back, "/about");
  await clickAndWaitForNavigation(back, "/settings");
  await expect.poll(() => about.evaluate((node) => node.getBoundingClientRect().top)).toBe(top);
});
