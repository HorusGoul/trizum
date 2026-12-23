import {
  activeOverlay,
  activeScreen,
  activeToast,
  clickAndWaitForNavigation,
  expectSaveAndNavigationComplete,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import {
  createExpenseLogFixture,
  createPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.describe("Compact navigation", () => {
  test.use({ viewport: { width: 320, height: 540 }, hasTouch: true, reducedMotion: "reduce" });

  test("Back stays tappable over the Stats podium", async ({ harness, page }) => {
    const fixture = createExpenseLogFixture(1);

    const participants = [
      ...Object.values(defaultParticipants),
      { id: "d", name: "Drew" },
      { id: "e", name: "Eli" },
      { id: "f", name: "Finn" },
    ];

    const { partyId } = await harness.seedJoinedParty({
      fixture: {
        ...fixture,
        party: {
          ...fixture.party,
          participants: Object.fromEntries(participants.map((person) => [person.id, person])),
        },
        expenses: [
          {
            ...fixture.expenses[0]!,
            paidBy: Object.fromEntries(
              participants.map(({ id }, index) => [id, 600 - index * 100]),
            ),
          },
        ],
      },
      memberParticipantId: defaultParticipants.blair.id,
    });

    const partyPath = `/party/${partyId}?tab=balances`;
    await harness.navigate(partyPath);
    await harness.navigate(`/party/${partyId}/stats`);
    const screen = activeScreen(page);
    const avatar = screen.getByText("B", { exact: true }).first();
    await avatar.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await expect(avatar).toBeInViewport();
    const back = screen.getByRole("button", { name: "Go Back" });

    // Tap the overlap directly. A locator tap may retry on a clear part of Back.
    const point = await back.evaluate((button) => {
      const rect = button.getBoundingClientRect();

      return { x: rect.right - 12, y: rect.top + rect.height / 2 };
    });

    await page.touchscreen.tap(point.x, point.y);
    await waitForNavigationComplete(page, partyPath, { heading: /Weekend trip/ });
  });

  test("cancel and save return through settings to the scrolled Balances tab", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createExpenseLogFixture(32),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const partyPath = `/party/${partyId}?tab=balances`;
    const settings = `/party/${partyId}/settings`;
    const screen = activeScreen(page);
    const balances = screen.getByRole("tabpanel", { name: "Balances" });
    const back = screen.getByRole("button", { name: "Go Back" });
    const details = screen.getByRole("link", { name: /Party title, description and icon/ });
    const field = screen.getByLabel("Name", { exact: true });
    const save = screen.getByRole("button", { name: "Save", exact: true });

    async function openSettingsAt(offset: number) {
      await balances.evaluate((panel, top) => {
        panel.scrollTop = top;
      }, offset);
      await expect(balances).toHaveJSProperty("scrollTop", offset);
      await screen.getByRole("link", { name: /Weekend trip/ }).tap();
      await waitForNavigationComplete(page, settings, { heading: "Party Settings" });
    }

    await harness.navigate(partyPath);
    await expect(balances.getByRole("heading", { name: "How should I balance?" })).toBeVisible();
    await openSettingsAt(40);
    await back.tap();
    await waitForNavigationComplete(page, partyPath, { heading: /Weekend trip/ });
    await expect(balances).toHaveJSProperty("scrollTop", 40);
    await openSettingsAt(90);
    await clickAndWaitForNavigation(details, `${settings}/details`, { heading: "Party details" });
    await expect(save).toHaveCount(0);
    await field.fill("Discard this");
    await expect(save).toBeVisible();
    await back.tap();
    await waitForNavigationComplete(page, settings, { heading: "Party Settings" });
    await clickAndWaitForNavigation(details, `${settings}/details`, { heading: "Party details" });
    await expect(field).toHaveValue("Weekend trip");
    await field.clear();
    await expect(screen.getByText("Title is required")).toBeVisible();
    await expect(save).toHaveCount(0);
    await field.fill("Lake weekend");
    await save.press("Enter");
    await expectSaveAndNavigationComplete(page, {
      expectedPath: settings,
      heading: "Party Settings",
      toastText: "Party details saved!",
    });
    await expect(details).toContainText("Lake weekend");
    await back.tap();
    await waitForNavigationComplete(page, partyPath, { heading: /Lake weekend/ });
    await expect(screen.getByRole("tab", { name: "Balances", selected: true })).toBeVisible();
    await expect(balances).toHaveJSProperty("scrollTop", 90);
  });

  test.describe("Spanish", () => {
    test.use({ locale: "es-ES", colorScheme: "dark" });

    test("a direct license error keeps its title and keyboard Back to About", async ({
      harness,
      page,
    }) => {
      await page.route("**/THIRD-PARTY-LICENSES.txt", (route) => route.fulfill({ status: 503 }));
      await harness.goto("/about/third-party-licenses");
      const screen = activeScreen(page);
      await expect(screen.getByText(/Error al cargar las licencias\. Por favor/)).toBeVisible();
      await expect(
        screen.getByRole("heading", { level: 1, name: "Licencias de Terceros" }),
      ).toBeInViewport();
      await screen.getByRole("button", { name: "Volver" }).press("Enter");
      await waitForNavigationComplete(page, "/about", { heading: "Acerca de" });
    });
  });
});

test("keyboard Save in the template calculator returns to the list exactly once", async ({
  harness,
  page,
}) => {
  await page.setViewportSize({ width: 840, height: 390 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const list = `/party/${partyId}/settings/expense-templates`;
  const screen = activeScreen(page);
  await harness.navigate(list);
  const add = screen.getByRole("link", { name: "Add", exact: true });
  await clickAndWaitForNavigation(add, `${list}/new`, { heading: "New template" });
  const save = screen.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expectSaveAndNavigationComplete(page, {
    expectedPath: list,
    heading: "Expense templates",
    toastText: "Expense template created",
  });
  const confirmation = activeToast(page, "Expense template created");
  await expect(confirmation).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 100));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(100);
  await clickAndWaitForNavigation(add, `${list}/new`, { heading: "New template" });
  await screen.getByLabel("Name", { exact: true }).fill("Breakfast");
  await screen.getByLabel("Amount", { exact: true }).click();
  await expect(activeOverlay(page, "application", "Calculator")).toBeVisible();
  await page.keyboard.type("24");
  await save.focus();
  await expect(page).toHaveURL(/calculator=amount/);
  await page.keyboard.press("Enter");
  await expectSaveAndNavigationComplete(page, {
    expectedPath: list,
    heading: "Expense templates",
    toastText: "Expense template created",
  });
  await expect(screen.getByRole("link", { name: /Breakfast/ })).toHaveCount(1);
  await expect(confirmation).toBeHidden();
  expect(await page.evaluate(() => window.scrollY)).toBe(100);
});

test("incomplete payment links and a missing template keep their direct-entry parents", async ({
  harness,
  page,
}) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const party = `/party/${partyId}`;
  const screen = activeScreen(page);
  const back = screen.getByRole("button", { name: "Go Back" });

  for (const route of ["pay", "transfer-debt"]) {
    await harness.goto(`${party}/${route}`);
    await expect(screen.getByText("Go back and try again from the balances list.")).toBeVisible();
    await clickAndWaitForNavigation(back, `${party}?tab=balances`, {
      ready: screen.getByRole("tab", { name: "Balances", selected: true }),
    });
  }

  const templates = `${party}/settings/expense-templates`;
  await harness.goto(`${templates}/deleted`);
  await expect(screen.getByRole("heading", { name: "Template not found" })).toBeVisible();
  await clickAndWaitForNavigation(back, templates, { heading: "Expense templates" });
});
