import {
  activeMenu,
  activeScreen,
  clickAndWaitForNavigation,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import type { Locator, Page } from "@playwright/test";
import { expect, test, type BrowserHarness } from "./harness/trizum.fixture";
import { HomePage } from "./pages/home.page";
import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";

test.describe("Home party management", () => {
  test("orders active parties by pinned and recent use, and moves archived parties to their own screen", async ({
    harness,
    page,
  }) => {
    const homePage = new HomePage(page);
    await harness.seedPartyList({});

    const partyIds = await page.evaluate(
      async ({ fixtures, memberParticipantId }) => {
        const internalWindow = window;

        const [pinnedFixture, recentFixture, archivedFixture] = fixtures;

        const pinnedPartyId =
          await internalWindow.__internal_createPartyFromMigrationData(pinnedFixture);

        const recentPartyId =
          await internalWindow.__internal_createPartyFromMigrationData(recentFixture);

        const archivedPartyId =
          await internalWindow.__internal_createPartyFromMigrationData(archivedFixture);

        await internalWindow.__internal_seedPartyListState({
          username: "Harness User",
          phone: "",
          parties: {
            [pinnedPartyId]: true,
            [recentPartyId]: true,
            [archivedPartyId]: true,
          },
          pinnedParties: {
            [pinnedPartyId]: true,
          },
          archivedParties: {
            [archivedPartyId]: true,
          },
          lastUsedAt: {
            [pinnedPartyId]: 100,
            [recentPartyId]: 300,
            [archivedPartyId]: 200,
          },
          participantInParties: {
            [pinnedPartyId]: memberParticipantId,
            [recentPartyId]: memberParticipantId,
            [archivedPartyId]: memberParticipantId,
          },
        });

        return {
          pinnedPartyId,
          recentPartyId,
          archivedPartyId,
        };
      },
      {
        fixtures: [
          createNamedPartyFixture("Pinned dinner club", "A standing monthly tab."),
          createNamedPartyFixture("Recent ski trip", ""),
          createNamedPartyFixture("Archived picnic", "Done and dusted, but still worth keeping."),
        ],
        memberParticipantId: defaultParticipants.blair.id,
      },
    );

    await test.step("show only active parties on the home screen", async () => {
      await harness.navigate("/");

      const partyCards = homePage.partyCards;

      await expect(partyCards).toHaveCount(2);
      await expect(partyCards.nth(0)).toContainText("Pinned dinner club");
      await expect(partyCards.nth(0)).toContainText("Alex");
      await expect(partyCards.nth(0)).toContainText("Casey");
      await expect(partyCards.nth(0)).not.toContainText("Blair");
      await expect(partyCards.nth(1)).toContainText("Recent ski trip");
      await expect(partyCards.nth(1)).toContainText("Alex");
      await expect(partyCards.nth(1)).toContainText("Casey");
      await expect(partyCards.nth(1)).not.toContainText("Blair");
      await expect(homePage.partyCard(/Archived picnic/)).toHaveCount(0);
    });

    await test.step("clicking the card surface still opens the party", async () => {
      const partyCards = homePage.partyCards;

      await partyCards.nth(1).click();
      await expect(page).toHaveURL(new RegExp(partyIds.recentPartyId));

      await harness.navigate("/");
      await expect(homePage.partyCard(/Recent ski trip/)).toBeVisible();
    });

    await test.step("reveal the action button while the card is hovered", async () => {
      const recentPartyCard = homePage.partyCards.nth(1);

      const recentPartyActionButton = recentPartyCard.getByRole("button", {
        name: "Party actions",
      });

      await page.mouse.move(0, 0);
      await expect(recentPartyActionButton).toHaveCSS("opacity", "0");

      await recentPartyCard.hover();

      await expect(recentPartyActionButton).toHaveCSS("opacity", "1");

      await recentPartyActionButton.click();

      // The menu makes its trigger inert. Check that the expanded trigger
      // remains visible behind it without trying to interact with the card.
      await expect(
        page.getByRole("button", { name: "Party actions Recent ski trip", expanded: true }),
      ).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "Archive party" })).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();

      // A keyboard opens the same menu with the arrow keys, lands on its first
      // action, and can jump to another by typing.
      await recentPartyActionButton.focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("menuitem").first()).toBeFocused();
      await page.keyboard.press("a");
      await expect(page.getByRole("menuitem", { name: "Archive party" })).toBeFocused();

      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();
    });

    await test.step("pin and unpin a recent party from its context menu", async () => {
      const skiTrip = homePage.partyLink("Recent ski trip");
      await skiTrip.click({ button: "right" });
      await activeMenu(page).getByRole("menuitem", { name: "Pin party", exact: true }).click();
      await expect(homePage.partyCards.first()).toContainText("Recent ski trip");
      await expect(page.getByRole("heading", { name: "Recent parties" })).toHaveCount(0);

      await skiTrip.click({ button: "right" });
      await activeMenu(page).getByRole("menuitem", { name: "Unpin party" }).click();
      await expect(homePage.partyCards.first()).toContainText("Pinned dinner club");
      await expect(page.getByRole("heading", { name: "Recent parties" })).toBeVisible();
    });

    await test.step("list archived parties on the archived screen", async () => {
      await homePage.openArchivedParties();

      await expect(page).toHaveURL(/\/archived(?:\?.*)?$/);
      await expect(homePage.partyCards).toHaveCount(1);
      await expect(homePage.partyCards.nth(0)).toContainText("Archived picnic");
      await expect(homePage.partyCards.nth(0)).not.toContainText("Last used");
    });

    await test.step("restore an archived party back to the home screen", async () => {
      const archivedPartyCard = homePage.partyCards.nth(0);

      const archivedPartyActionButton = archivedPartyCard.getByRole("button", {
        name: "Party actions",
      });

      await page.mouse.move(0, 0);
      await expect(archivedPartyActionButton).toHaveCSS("opacity", "0");

      await archivedPartyCard.hover();
      await expect(archivedPartyActionButton).toHaveCSS("opacity", "1");

      await archivedPartyActionButton.click();
      await page.getByRole("menuitem", { name: "Restore to home" }).click();

      await expect(page.getByRole("heading", { name: "No archived parties" })).toBeVisible();

      await harness.navigate("/");

      const partyCards = homePage.partyCards;

      await expect(homePage.partyCard(/Archived picnic/)).toBeVisible();
      await expect(partyCards).toHaveCount(3);
      await expect(partyCards.nth(0)).toContainText("Pinned dinner club");
    });
  });

  test("keeps floating Add above desktop party actions until it hides", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });

    const parties = await harness.seedParties(
      Array.from({ length: 10 }, () => createImbalancedPartyFixture()),
    );

    await harness.seedPartyList({
      parties: Object.fromEntries(parties.map(({ partyId }) => [partyId, true])),
      participantInParties: Object.fromEntries(
        parties.map(({ partyId }) => [partyId, defaultParticipants.blair.id]),
      ),
    });

    const screen = activeScreen(page);
    const add = screen.getByRole("button", { name: "Add or create" });
    const rows = screen.getByRole("button", { name: "Party actions" });
    // Balance summaries load independently and change the row heights.
    await expect(screen.getByText("Your balance", { exact: true })).toHaveCount(10);
    await page.evaluate(() => document.fonts.ready);
    const box = (await add.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    const scroller = screen.getByRole("tabpanel").locator("header").locator("..");

    const alignRow = async (index: number) => {
      const row = (await rows.nth(index).boundingBox())!;
      await scroller.evaluate(
        (node, delta) => {
          node.scrollTop += delta;
        },
        row.y + row.height / 2 - y,
      );
    };

    // The row menu stays clickable when Add scrolls out of the way.
    await alignRow(7);
    await expect.poll(async () => (await add.boundingBox())!.height).toBeLessThan(12);
    await page.mouse.click(x, y);
    await expect(activeMenu(page).getByRole("menuitem", { name: "Archive party" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(activeMenu(page)).toBeHidden();

    // Reverse by one row so a real mouse click has two competing targets.
    await alignRow(6);
    await expect.poll(() => add.boundingBox()).toEqual(box);
    await page.mouse.click(x, y);
    await expect(activeMenu(page).getByRole("menuitem")).toHaveText([
      "Create a new Party",
      "Join a party",
      "Import from Tricount",
    ]);
  });

  test("loads personal balances on a fresh visit without opening expense histories", async ({
    harness,
    page,
  }) => {
    const home = new HomePage(page);

    const dinner = createImbalancedPartyFixture();
    dinner.party.name = "Dinner club";

    const [active, archived, even] = await harness.seedParties([
      createImbalancedPartyFixture(),
      createImbalancedPartyFixture(),
      {
        ...dinner,
        expenses: [
          ...dinner.expenses,
          {
            name: "Blair pays Alex back",
            paidAt: "2026-02-15T12:00:00.000Z",
            paidBy: { [defaultParticipants.blair.id]: 3000 },
            shares: { [defaultParticipants.alex.id]: { type: "exact", value: 3000 } },
            photos: [],
          },
        ],
      },
    ]);

    await harness.seedPartyList({
      parties: { [active.partyId]: true, [archived.partyId]: true, [even.partyId]: true },
      archivedParties: { [archived.partyId]: true },
      participantInParties: {
        [active.partyId]: defaultParticipants.blair.id,
        [archived.partyId]: defaultParticipants.alex.id,
        [even.partyId]: defaultParticipants.blair.id,
      },
    });

    await harness.goto("/");
    await expect(home.partyCard("Weekend trip")).toContainText(/Your balance\s*-€30\.00/);
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.__internal_getBalanceDocumentStates?.(id).chunks,
          even.partyId,
        ),
      )
      .toEqual([{ balances: "ready", expenses: "missing" }]);
    await expect(home.partyCard("Dinner club")).not.toContainText("Your balance");

    const chunks = await page.evaluate(
      (id) => window.__internal_getBalanceDocumentStates?.(id).chunks,
      active.partyId,
    );

    expect(chunks).toEqual([{ balances: "ready", expenses: "missing" }]);

    await home.openArchivedParties();
    await expect(home.partyCard("Weekend trip")).toContainText(/Your balance\s*\+€60\.00/);
  });

  test("updates the visible balance when switching languages in Profile without reloading", async ({
    harness,
    page,
  }) => {
    const [{ partyId }] = await harness.seedParties([createImbalancedPartyFixture()]);
    await harness.seedPartyList({
      locale: "en",
      parties: { [partyId]: true },
      participantInParties: { [partyId]: defaultParticipants.blair.id },
    });
    await harness.goto("/");
    const home = new HomePage(page);
    const trip = home.partyCard("Weekend trip");
    await expect(trip).toContainText(/Your balance\s*-€30\.00/);
    await home.profileTab.click();
    const screen = activeScreen(page);
    await screen.getByRole("button", { name: /Language/ }).click();
    await page.getByRole("option", { name: "Español" }).click();
    await screen.getByRole("tab", { name: "Grupos" }).click();
    await expect(trip).toContainText(/Tu balance\s*-30,00\s*€/);
  });

  test("keeps an archived participant's debt visible before and after archiving the party", async ({
    harness,
    page,
  }) => {
    const home = new HomePage(page);
    const trip = createImbalancedPartyFixture();
    const blair = defaultParticipants.blair;

    const [active] = await harness.seedParties([
      {
        ...trip,
        party: {
          ...trip.party,
          participants: { ...trip.party.participants, [blair.id]: { ...blair, isArchived: true } },
        },
      },
    ]);

    await harness.seedPartyList({
      parties: { [active.partyId]: true },
      participantInParties: { [active.partyId]: blair.id },
    });

    await harness.goto("/");
    const tripRow = home.partyCard("Weekend trip");
    await expect(tripRow).toContainText(/Your balance\s*-€30\.00/);
    await home.partyLink("Weekend trip").click({ button: "right" });
    await activeMenu(page).getByRole("menuitem", { name: "Archive party" }).click();
    await home.openArchivedParties();
    await expect(tripRow).toContainText(/Your balance\s*-€30\.00/);
  });

  test("opens home party actions from a touch long press", async ({ harness, page }) => {
    await seedCampingWeekend({ harness, page });

    await harness.navigate("/");
    await page.setViewportSize({ width: 390, height: 844 });

    await expect(page.getByRole("button", { name: "Party actions" })).toHaveCSS("opacity", "0");

    const partyLink = page.getByRole("link", { name: "Camping weekend" });

    await test.step("a slow mouse click still opens the party", async () => {
      await partyLink.hover();
      await page.mouse.down();
      // oxlint-disable-next-line trizum-e2e/screen-readiness -- Exercise the duration of a long press.
      await page.waitForTimeout(650);
      await page.mouse.up();

      await expect(page).toHaveURL(/\/party\//);
      await expect(page.getByRole("dialog", { name: "Camping weekend" })).toHaveCount(0);

      await harness.navigate("/");
    });

    await touchHold(partyLink);

    const partyActionsDialog = page.getByRole("dialog", {
      name: "Camping weekend",
    });

    const archivePartyButton = page.getByRole("button", {
      name: "Archive party",
    });

    await expect.poll(async () => page.evaluate(() => window.location.pathname)).toBe("/");
    await expect(partyActionsDialog).toBeVisible();
    await expect(archivePartyButton).toBeVisible();

    const sheetBackdrop = page.locator(".react-modal-sheet-backdrop");

    await sheetBackdrop.click({ position: { x: 10, y: 10 } });

    await expect(archivePartyButton).toHaveCount(0);

    await touchHold(partyLink);

    await expect(archivePartyButton).toBeVisible();

    await archivePartyButton.click();

    await expect(page.getByRole("heading", { name: "No active parties right now" })).toBeVisible();
  });
});

async function seedCampingWeekend({ harness, page }: { harness: BrowserHarness; page: Page }) {
  await harness.seedPartyList({});

  await page.evaluate(
    async ({ fixture, memberParticipantId }) => {
      const internalWindow = window;

      const partyId = await internalWindow.__internal_createPartyFromMigrationData(fixture);

      await internalWindow.__internal_seedPartyListState({
        username: "Harness User",
        phone: "",
        parties: {
          [partyId]: true,
        },
        participantInParties: {
          [partyId]: memberParticipantId,
        },
      });
    },
    {
      fixture: createNamedPartyFixture("Camping weekend", "Shared meals and supplies."),
      memberParticipantId: defaultParticipants.blair.id,
    },
  );
}

async function touchHold(target: Locator) {
  const touch = { pointerType: "touch", pointerId: 1, isPrimary: true, button: 0 };

  await target.dispatchEvent("pointerdown", { ...touch, buttons: 1 });
  // oxlint-disable-next-line trizum-e2e/screen-readiness -- Exercise the duration of a long press.
  await target.page().waitForTimeout(650);
  await target.dispatchEvent("pointerup", { ...touch, buttons: 0 });
}

function createNamedPartyFixture(name: string, description: string) {
  return {
    party: {
      type: "party" as const,
      name,
      symbol: "🏕️",
      description,
      currency: "EUR" as const,
      participants: {
        [defaultParticipants.alex.id]: {
          ...defaultParticipants.alex,
        },
        [defaultParticipants.blair.id]: {
          ...defaultParticipants.blair,
        },
        [defaultParticipants.casey.id]: {
          ...defaultParticipants.casey,
        },
      },
    },
    expenses: [],
    photos: [],
  };
}

test.describe("Home party actions on a touch device", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a keyboard reaches the actions button and the sheet takes focus", async ({
    harness,
    page,
  }) => {
    await seedCampingWeekend({ harness, page });
    await harness.navigate("/");

    const actionsButton = page.getByRole("button", { name: "Party actions Camping weekend" });
    const sheet = page.getByRole("dialog", { name: "Camping weekend" });

    await expect(actionsButton).toHaveCSS("opacity", "0");

    await page.getByRole("link", { name: "Camping weekend" }).focus();
    await page.keyboard.press("Tab");

    await expect(actionsButton).toBeFocused();
    await expect(actionsButton).toHaveCSS("opacity", "1");

    await page.keyboard.press("Enter");

    await expect(sheet).toBeVisible();
    await expect(actionsButton).toHaveAttribute("aria-expanded", "true");
    await expect
      .poll(() => sheet.evaluate((dialog) => dialog.contains(document.activeElement)))
      .toBe(true);

    await page.keyboard.press("Escape");

    await expect(sheet).toHaveCount(0);
    await expect(actionsButton).toBeFocused();
  });
});

test("Premium returns take priority over opening the last party on launch", async ({
  harness,
  page,
}) => {
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));

  const { partyId } = await harness.seedJoinedParty({
    fixture: createNamedPartyFixture("Premium return party", "Launch shortcut"),
    memberParticipantId: defaultParticipants.alex.id,
    openLastPartyOnLaunch: true,
  });

  await harness.goto("/?premium=true");
  await expect(page.getByRole("link", { name: "Premium return party", exact: true })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/" && !url.searchParams.has("premium"));
  await harness.goto("/");
  await expect(page).toHaveURL((url) => url.pathname === `/party/${partyId}`);
});

test.describe("Home navigation", () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });

  test("keeps first-visit actions above the bar in Spanish and respects reduced motion", async ({
    harness,
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
    await harness.seedPartyList({ username: "", locale: "es" });
    const screen = activeScreen(page);
    const parties = screen.getByRole("tabpanel", { name: "Grupos" });
    const profile = screen.getByRole("tab", { name: "Perfil" });
    await expect(parties.getByRole("button", { name: /Añadir o crear/ })).toHaveCount(0);
    const actions = parties.getByRole("link");
    await expect(actions).toHaveText([
      "Crear un Grupo",
      "Unirse a un Grupo",
      "Importar desde Tricount",
      "Iniciar sesión",
    ]);
    await page.evaluate(() => document.fonts.ready);
    const last = (await actions.last().boundingBox())!;
    const bar = (await profile.boundingBox())!;
    expect(last.y + last.height).toBeLessThan(bar.y);

    await profile.tap();
    const panel = screen.getByRole("tabpanel", { name: "Perfil" });
    expect(await panel.evaluate((node) => node.getBoundingClientRect().left)).toBe(0);
  });

  test("keeps both scroll positions and shows only the current screen's navigation", async ({
    harness,
    page,
  }) => {
    // The two headers share a mask in dark mode. Light Profile uses a softer gradient.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));

    const parties = await harness.seedParties(
      Array.from({ length: 8 }, (_, i) => createNamedPartyFixture(`Trip ${i + 1}`, "")),
    );

    await harness.seedPartyList({
      username: "Maya",
      parties: Object.fromEntries(parties.map(({ partyId }) => [partyId, true])),
      participantInParties: Object.fromEntries(
        parties.map(({ partyId }) => [partyId, defaultParticipants.blair.id]),
      ),
      archivedParties: { [parties[7].partyId]: true },
      pinnedParties: { [parties[0].partyId]: true },
      lastUsedAt: Object.fromEntries(parties.map(({ partyId }, i) => [partyId, 10 - i])),
    });
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px");
    });
    const home = new HomePage(page);
    const screen = activeScreen(page);
    const bar = screen.getByRole("tablist");
    const panel = screen.getByRole("tabpanel");
    const scroller = panel.locator("header").locator("..");
    const scrollPosition = () => scroller.evaluate((node) => node.scrollTop);
    await expect(screen.getByRole("heading", { name: "Pinned" })).toBeVisible();
    await expect(screen.getByRole("heading", { name: "Recent parties" })).toBeVisible();

    const headerBackdrop = () =>
      panel.locator("header").evaluate((header) => {
        const backdrop = getComputedStyle(header, "::before");

        return {
          top: header.getBoundingClientRect().top,
          mask: backdrop.maskImage,
          filter: backdrop.backdropFilter,
          background: backdrop.backgroundColor,
        };
      });

    const initialBackdrop = await headerBackdrop();
    expect(initialBackdrop.mask).toContain("linear-gradient");
    expect(initialBackdrop.filter).toContain("blur(");

    const left = (await home.partiesTab.boundingBox())!;
    const right = (await home.profileTab.boundingBox())!;
    expect(left.width).toEqual(right.width);
    expect(left.height).toBeGreaterThanOrEqual(44);
    expect(left.x).toBeGreaterThan(30);
    expect(left.y + left.height).toBeLessThanOrEqual(568 - 34);

    const add = screen.getByRole("button", { name: "Add or create" });
    const action = (await add.boundingBox())!;
    expect(action.width).toBe(56);
    expect(action.x + action.width).toBeCloseTo(320 - 16, 0);
    expect(left.y - (action.y + action.height)).toBeCloseTo(18, 0);

    await scroller.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect.poll(async () => (await add.boundingBox())!.height).toBeLessThan(12);
    expect(await headerBackdrop()).toEqual(initialBackdrop);
    await scroller.evaluate((node) => {
      node.scrollTop -= 14;
    });
    await expect.poll(() => add.boundingBox()).toEqual(action);
    const menuTop = await scrollPosition();
    expect(menuTop).toBeGreaterThan(0);
    const archive = (await home.archivedPartiesLink.boundingBox())!;
    expect(archive.y + archive.height).toBeLessThan(action.y);
    await add.tap();
    const items = activeMenu(page).getByRole("menuitem");
    await expect(items).toHaveText(["Create a new Party", "Join a party", "Import from Tricount"]);
    await page.keyboard.press("Escape");
    await expect(activeMenu(page)).toBeHidden();
    expect(await scrollPosition()).toBe(menuTop);

    await scroller.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    const listTop = await scrollPosition();

    await home.profileTab.tap();
    const profileTitle = screen.getByRole("heading", { name: "Profile" });
    await expect(profileTitle).toBeInViewport({ ratio: 1 });
    await expect(add).not.toBeInViewport();
    expect(await headerBackdrop()).toEqual(initialBackdrop);
    await expect(profileTitle.getByRole("link")).toHaveCount(0);
    await panel.evaluate((node) => {
      node.scrollTop = 90;
    });
    await home.partiesTab.tap();
    await expect.poll(scrollPosition).toBe(listTop);
    expect(await headerBackdrop()).toEqual(initialBackdrop);
    await home.partiesTab.press("ArrowRight");
    await expect(home.profileTab).toBeFocused();
    await expect.poll(scrollPosition).toBe(90);
    await clickAndWaitForNavigation(
      screen.getByRole("link", { name: /Get paid/ }),
      "/settings/payment-methods",
      { heading: /^Get paid$/ },
    );
    await expect(bar).toHaveCount(0);
    await expect(
      screen.getByRole("heading", { name: "Get paid", exact: true }).getByRole("link"),
    ).toHaveCount(0);
    await screen.getByRole("button", { name: "Go Back" }).tap();
    await waitForNavigationComplete(page, "/", { heading: "Profile" });
    await expect(home.profileTab).toHaveAttribute("aria-selected", "true");
    await expect.poll(scrollPosition).toBe(90);
    await home.partiesTab.tap();
    await expect.poll(scrollPosition).toBe(listTop);
    await clickAndWaitForNavigation(home.partyLink("Trip 7"), `/party/${parties[6].partyId}`);
    await expect(bar).toHaveCount(1);
    await expect(bar.getByRole("tab")).toHaveText(["Expenses", "Balances"]);
    await expect(
      screen.getByRole("heading", { name: /Trip 7/ }).getByRole("link"),
    ).toHaveAccessibleDescription("Party Settings");
    await page.goBack();
    await waitForNavigationComplete(page, "/", { ready: home.partiesTab });
    await expect(bar.getByRole("tab")).toHaveText(["Parties", "Profile"]);
    await expect(home.partiesTab).toHaveAttribute("aria-selected", "true");
    await expect.poll(scrollPosition).toBe(listTop);

    await home.openArchivedParties();
    await expect(home.partyLink("Trip 8")).toBeVisible();
    await screen.getByRole("button", { name: "Go Back" }).tap();
    await waitForNavigationComplete(page, "/", { ready: home.partiesTab });
    await expect(home.partiesTab).toHaveAttribute("aria-selected", "true");
    await expect.poll(scrollPosition).toBe(listTop);
  });

  test("reverses a touch swipe across the midpoint without opening a party", async ({
    harness,
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "Continuous touch input uses the Chrome DevTools Protocol.",
    );
    await seedCampingWeekend({ harness, page });
    const home = new HomePage(page);
    await expect(home.partyLink("Camping weekend")).toBeVisible();
    const session = await page.context().newCDPSession(page);

    const move = (x: number) =>
      session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: 145 }],
      });

    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 290, y: 145 }],
    });

    for (const x of [240, 190, 130, 75]) await move(x);
    await expect(home.profileTab).toHaveAttribute("aria-selected", "true");

    for (const x of [130, 200, 260, 290]) await move(x);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(home.partiesTab).toHaveAttribute("aria-selected", "true");
    await expect(home.partyLink("Camping weekend")).toBeInViewport({ ratio: 1 });
  });
});
