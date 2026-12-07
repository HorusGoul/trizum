import type { Page } from "@playwright/test";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { HomePage } from "./pages/home.page";
import { WhoAreYouPage } from "./pages/who-are-you.page";

const variants = [
  { id: "story", heading: "Split any bill in seconds" },
  { id: "wizard", heading: "Split expenses, stay even." },
  { id: "sandbox", heading: "Split expenses, effortlessly." },
] as const;

const mobileViewports = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
] as const;

const partyUrl = /\/party\/[^/?]+\?tab=expenses(?:&.*)?$/;

/** The sign-in finale says "Open party" instead of skipping when the device is offline. */
const leaveSignInButton =
  /^(Continue without signing in|Not now, open my party|Skip for now|Open party)$/;

async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, viewportWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));

  expect(scrollWidth).toBeLessThanOrEqual(viewportWidth);
}

async function expectPartyOpenedAsCreator(page: Page, partyName: string) {
  await expect(page).toHaveURL(partyUrl);
  await expect(page.getByRole("heading", { name: new RegExp(partyName) })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who are you?" })).toBeHidden();
}

async function finishSignInStep(page: Page, partyName: string) {
  // The home screen stays mounted, hidden, under onboarding and may list the party too.
  await expect(page.getByText(partyName, { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: leaveSignInButton }).click();
}

test.describe("Onboarding", () => {
  test.use({ onboardingCompleted: false, viewport: mobileViewports[0] });

  test("opens on the first launch without a switcher", async ({ harness, page }) => {
    await harness.gotoHome();

    await expect(page).toHaveURL(/\/onboarding\?/);
    await expect(page).toHaveURL(/variant=story/);
    await expect(page).toHaveURL(/clean=true/);
    await expect(page.getByRole("heading", { name: "Split any bill in seconds" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Onboarding prototype" })).toBeHidden();
  });

  for (const variant of variants) {
    test(`fits the ${variant.id} prototype on phones`, async ({ harness, page }) => {
      await harness.goto(`/onboarding?variant=${variant.id}&clean=true`);

      for (const viewport of mobileViewports) {
        await test.step(`${viewport.width} × ${viewport.height}`, async () => {
          await page.setViewportSize(viewport);
          await expect(page.getByRole("heading", { name: variant.heading })).toBeVisible();
          await expect(page.getByRole("button", { name: /^Create a party$|^Next$/ })).toBeVisible();
          await expectNoHorizontalOverflow(page);
        });
      }
    });
  }

  test("switches between prototypes outside a clean launch", async ({ harness, page }) => {
    await harness.goto("/onboarding");

    const switcher = page.getByRole("group", { name: "Onboarding prototype" });

    for (const variant of [...variants].reverse()) {
      await switcher.getByRole("button", { name: new RegExp(variant.id, "i") }).click();
      await expect(page).toHaveURL(new RegExp(`variant=${variant.id}`));
      await expect(page.getByRole("heading", { name: variant.heading })).toBeVisible();
    }
  });

  test("creates a party in the story and opens it as the creator", async ({ harness, page }) => {
    const partyName = "Story weekend";

    await harness.gotoHome();
    await expect(page).toHaveURL(/\/onboarding\?/);

    await test.step("read the story", async () => {
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByRole("heading", { name: "Works offline. Syncs live." })).toBeVisible();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(
        page.getByRole("heading", { name: "Any currency. Zero awkward math." }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Get started" }).click();
    });

    await test.step("create the party", async () => {
      await page.getByRole("button", { name: /Start a new party/ }).click();
      await page.getByRole("textbox", { name: "Party name" }).fill(partyName);
      await page.getByRole("textbox", { name: "Your name" }).fill("Morgan");
      await page.getByRole("button", { name: "Create party" }).click();
      await expect(page.getByText("Party created")).toBeVisible();
    });

    await test.step("stay on the sign-in step across a reload", async () => {
      await expect(page).toHaveURL(/step=signin/);
      await expect(page).toHaveURL(/partyId=/);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Keep your party safe" })).toBeVisible();
      await expect(
        page.getByText(partyName, { exact: true }).filter({ visible: true }),
      ).toBeVisible();
    });

    await test.step("skip signing in and open the party", async () => {
      await finishSignInStep(page, partyName);
      await expectPartyOpenedAsCreator(page, partyName);
    });
  });

  test("steps back through the story with browser Back", async ({ harness, page }) => {
    await harness.goto("/onboarding?variant=story&clean=true");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Get started" }).click();
    await page.getByRole("button", { name: /Join with a link or QR/ }).click();
    await expect(page.getByRole("heading", { name: "Join a party" })).toBeVisible();
    await expect(page).toHaveURL(/step=join/);

    await page.goBack();
    await expect(page.getByRole("heading", { name: "How do you want to start?" })).toBeVisible();
    await expect(page).toHaveURL(/step=choose/);
    // The new step's heading takes focus, so keyboard users start reading there.
    await expect(page.getByRole("heading", { name: "How do you want to start?" })).toBeFocused();

    await page.getByRole("button", { name: /Start a new party/ }).click();
    await expect(page.getByRole("heading", { name: "Set up your party" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "How do you want to start?" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "How do you want to start?" })).toBeVisible();
  });

  test("creates a party in the wizard, one question at a time", async ({ harness, page }) => {
    const partyName = "Wizard dinner";

    await harness.goto("/onboarding?variant=wizard&clean=true");
    await page.getByRole("button", { name: "Create a party" }).click();

    await test.step("name the party", async () => {
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Title is required")).toBeVisible();
      await page.getByRole("textbox", { name: "Party name" }).fill(partyName);
      await page.getByRole("button", { name: "Next" }).click();
    });

    await test.step("keep the draft when stepping back and forth", async () => {
      await page.getByRole("textbox", { name: "Your name" }).fill("Morgan");
      await page.goBack();
      await expect(page.getByRole("heading", { name: "What are you splitting?" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Party name" })).toHaveValue(partyName);
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByRole("textbox", { name: "Your name" })).toHaveValue("Morgan");
    });

    await test.step("reject a name too long without losing it", async () => {
      const longName = "R".repeat(51);
      const friendField = page.getByRole("textbox", { name: "Add a friend" });

      await friendField.fill(longName);
      await friendField.press("Enter");
      await expect(page.getByText("Name must be less than 50 characters")).toBeVisible();
      await expect(friendField).toHaveValue(longName);
      await friendField.fill("");
    });

    await test.step("add people, including the name still being typed", async () => {
      await expect(page.getByRole("heading", { name: "Who's coming?" })).toBeVisible();
      await page.getByRole("textbox", { name: "Your name" }).fill("Morgan");
      await page.getByRole("textbox", { name: "Add a friend" }).fill("Riley");
      await page.getByRole("textbox", { name: "Add a friend" }).press("Enter");
      await expect(
        page.getByRole("list", { name: "People in this party" }).getByRole("listitem"),
      ).toHaveCount(1);
      await page.getByRole("textbox", { name: "Add a friend" }).fill("Taylor");
      await page.getByRole("button", { name: "Create party" }).click();
    });

    await test.step("skip signing in and open the party", async () => {
      await expect(page.getByText("3 people")).toBeVisible();
      await finishSignInStep(page, partyName);
      await expectPartyOpenedAsCreator(page, partyName);
    });
  });

  test("creates a party from the sandbox", async ({ harness, page }) => {
    const partyName = "Sandbox flat";

    await harness.goto("/onboarding?variant=sandbox&clean=true");

    await test.step("try the example party", async () => {
      await page.getByRole("button", { name: "Custom" }).click();
      await expect(page.getByRole("button", { name: "Custom" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.getByRole("button", { name: "Settle" }).click();
      await page.getByRole("button", { name: "Mark settled" }).click();
      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    });

    await test.step("create the party", async () => {
      await page.getByRole("button", { name: "Create a party" }).click();
      await page.getByRole("textbox", { name: "Party name" }).fill(partyName);
      await page.getByRole("button", { name: "Create & continue" }).click();
    });

    await test.step("skip signing in and open the party", async () => {
      await finishSignInStep(page, partyName);
      await expectPartyOpenedAsCreator(page, partyName);
    });
  });

  test("joins a party with its code, then offers sign-in", async ({ harness, page }) => {
    const whoAreYouPage = new WhoAreYouPage(page);
    const fixture = createPartyFixture();
    const seededParty = await harness.seedJoinableParty(fixture);

    await harness.goto("/onboarding?variant=story&clean=true&step=join");
    await page.getByRole("textbox", { name: "Link or code" }).fill(seededParty.joinCode);
    await page.getByRole("button", { name: "Join party" }).click();

    await test.step("choose who you are", async () => {
      await whoAreYouPage.expectLoaded();
      await whoAreYouPage.selectParticipant("Blair");
    });

    await test.step("reach the sign-in step for the joined party", async () => {
      await expect(page).toHaveURL(/\/onboarding\?.*step=signin/);
      await expect(page).toHaveURL(new RegExp(`partyId=${seededParty.partyId}`));
      await finishSignInStep(page, fixture.party.name);
    });

    await test.step("open the party as the chosen participant", async () => {
      await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}\\?tab=expenses`));
      await expect(page.getByRole("heading", { name: "Who are you?" })).toBeHidden();

      const partyList = await harness.readPartyList();

      expect(partyList.participantInParties[seededParty.partyId]).toBe("participant-blair");
    });
  });

  test("joins a creator-only party by adding yourself", async ({ harness, page }) => {
    const whoAreYouPage = new WhoAreYouPage(page);
    const baseFixture = createPartyFixture();
    const creator = defaultParticipants.alex;

    // Created with "add people later": only the creator is in it.
    const fixture = {
      ...baseFixture,
      party: { ...baseFixture.party, participants: { [creator.id]: { ...creator } } },
    };

    const seededParty = await harness.seedJoinableParty(fixture);

    await harness.goto("/onboarding?variant=wizard&clean=true&step=join");
    await page.getByRole("textbox", { name: "Link or code" }).fill(seededParty.joinCode);
    await page.getByRole("button", { name: "Join party" }).click();

    await test.step("add yourself next to the creator", async () => {
      await whoAreYouPage.expectLoaded();
      await expect(whoAreYouPage.participantOption(creator.name)).toBeVisible();
      await page.getByRole("radio", { name: "I'm not on this list — add myself" }).click({
        force: true,
      });

      const nameField = page.getByRole("textbox", { name: "Your name" });

      await nameField.fill("D".repeat(51));
      await whoAreYouPage.saveButton.click();
      await expect(page.getByText("Name must be less than 50 characters")).toBeVisible();

      await nameField.fill("Dani");
      await whoAreYouPage.saveButton.click();
    });

    await test.step("finish onboarding in the party", async () => {
      await finishSignInStep(page, fixture.party.name);
      await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}\\?tab=expenses`));
    });

    await test.step("keep the creator and remember the new participant", async () => {
      const partyList = await harness.readPartyList();
      const participantId = partyList.participantInParties[seededParty.partyId];

      expect(partyList.parties[seededParty.partyId]).toBe(true);
      expect(participantId).toBeTruthy();
      expect(participantId).not.toBe(creator.id);

      await harness.goto(`/party/${seededParty.partyId}/who`);
      await expect(whoAreYouPage.participantOption(creator.name)).toBeVisible();
      await expect(whoAreYouPage.participantOption("Dani")).toBeChecked();
    });
  });

  test("skipping lands on home and lasts across launches", async ({ harness, page }) => {
    const homePage = new HomePage(page);

    await harness.gotoHome();
    await expect(page).toHaveURL(/\/onboarding\?/);
    await page.getByRole("button", { name: "Skip", exact: true }).click();

    await expect(page).toHaveURL(/\/(?:\?.*)?$/);
    await homePage.expectLoaded();

    await harness.gotoHome();
    await expect(page).not.toHaveURL(/\/onboarding/);
    await homePage.expectLoaded();
    await expect(page.getByRole("link", { name: "Take a quick tour" })).toBeVisible();
  });
});
