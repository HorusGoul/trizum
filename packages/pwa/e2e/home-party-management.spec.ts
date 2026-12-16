import type { Locator, Page } from "@playwright/test";
import { expect, test, type BrowserHarness } from "./harness/trizum.fixture";
import { HomePage } from "./pages/home.page";
import { defaultParticipants } from "./harness/scenarios";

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
