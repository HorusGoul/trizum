import {
  createExpenseLogFixture,
  createExpenseLogTitle,
  createImbalancedPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { HomePage } from "./pages/home.page";
import { currentScreen, partyScreen } from "./pages/stack";

const otherPartyName = "Ski week";

test.describe("Screens side by side on a wide window", () => {
  test.beforeEach(async ({ harness, page }) => {
    // Room for three: the party list, a party and an expense.
    await page.setViewportSize({ width: 1500, height: 850 });

    const other = createImbalancedPartyFixture();

    const [party, otherParty] = await harness.seedParties([
      createExpenseLogFixture(3),
      { ...other, party: { ...other.party, name: otherPartyName } },
    ]);

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      parties: { [party.partyId]: true, [otherParty.partyId]: true },
      participantInParties: {
        [party.partyId]: defaultParticipants.blair.id,
        [otherParty.partyId]: defaultParticipants.blair.id,
      },
    });
    await harness.goto("/");
  });

  test("opens a party beside the list and an expense beside the party", async ({ page }) => {
    const homePage = new HomePage(page);

    await expect(page.getByText("Open a party to see it here.")).toBeVisible();

    await homePage.openParty("Weekend trip");
    await expect(currentScreen(page).getByRole("heading", { name: /Weekend trip/ })).toBeVisible();
    await expect(page.getByText("Open a party to see it here.")).toBeHidden();
    await homePage.expectPartyVisible(otherPartyName);

    await partyScreen(page)
      .getByRole("link", { name: new RegExp(createExpenseLogTitle(2)) })
      .click();
    await expect(
      currentScreen(page).getByRole("heading", { name: createExpenseLogTitle(2) }),
    ).toBeVisible();
    // All three are on show, and the two to the left still answer.
    await homePage.expectPartyVisible(otherPartyName);
    await expect(partyScreen(page).getByRole("heading", { name: /Weekend trip/ })).toBeVisible();

    await test.step("another expense takes the place of the open one", async () => {
      await partyScreen(page)
        .getByRole("link", { name: new RegExp(createExpenseLogTitle(0)) })
        .click();
      await expect(
        currentScreen(page).getByRole("heading", { name: createExpenseLogTitle(0) }),
      ).toBeVisible();

      // One Back leaves the expense: the first one was replaced, not covered.
      await page.goBack();
      await expect(page).toHaveURL(/\/party\/[^/]+\?tab=expenses$/);
      await expect(
        currentScreen(page).getByRole("heading", { name: /Weekend trip/ }),
      ).toBeVisible();
    });
  });

  test("switches party from the list with an expense open", async ({ page }) => {
    const homePage = new HomePage(page);

    await homePage.openParty("Weekend trip");
    await partyScreen(page).getByRole("tab", { name: "Balances" }).click();
    await partyScreen(page).getByRole("tab", { name: "Expenses" }).click();
    await partyScreen(page)
      .getByRole("link", { name: new RegExp(createExpenseLogTitle(2)) })
      .click();
    await expect(
      currentScreen(page).getByRole("heading", { name: createExpenseLogTitle(2) }),
    ).toBeVisible();

    await homePage.openParty(otherPartyName);

    // The other party replaces both the party and its expense, and starts on its own first tab.
    await expect(currentScreen(page).getByRole("heading", { name: otherPartyName })).toBeVisible();
    await expect(page.getByRole("heading", { name: createExpenseLogTitle(2) })).toBeHidden();
    await expect(
      currentScreen(page).getByRole("link", { name: /Cabin groceries/ }),
    ).toBeInViewport();

    await page.goBack();
    await expect(page.getByText("Open a party to see it here.")).toBeVisible();
  });

  test("leaves a party and its expense from the party's own Back button", async ({ page }) => {
    const homePage = new HomePage(page);

    await homePage.openParty("Weekend trip");
    await partyScreen(page)
      .getByRole("link", { name: new RegExp(createExpenseLogTitle(2)) })
      .click();
    await expect(
      currentScreen(page).getByRole("heading", { name: createExpenseLogTitle(2) }),
    ).toBeVisible();

    await partyScreen(page).getByRole("button", { name: "Go Back" }).click();

    await expect(page.getByText("Open a party to see it here.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Weekend trip/ })).toBeHidden();
  });

  test("opens a screen that takes the whole window over the panes, and returns to them", async ({
    page,
  }) => {
    const homePage = new HomePage(page);

    await homePage.openParty("Weekend trip");
    await partyScreen(page)
      .getByRole("link", { name: new RegExp(createExpenseLogTitle(2)) })
      .click();
    await partyScreen(page).getByRole("button", { name: "Add an expense" }).click();

    await expect(page.getByRole("heading", { name: "New expense" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Weekend trip/ })).toBeHidden();

    await page.goBack();

    await expect(
      currentScreen(page).getByRole("heading", { name: createExpenseLogTitle(2) }),
    ).toBeVisible();
    await expect(partyScreen(page).getByRole("heading", { name: /Weekend trip/ })).toBeVisible();
    await homePage.expectPartyVisible(otherPartyName);
  });

  test("shows the screens an expense belongs to when it is opened directly", async ({
    context,
    page,
  }) => {
    const homePage = new HomePage(page);

    await homePage.openParty("Weekend trip");
    await partyScreen(page)
      .getByRole("link", { name: new RegExp(createExpenseLogTitle(2)) })
      .click();
    await expect(page).toHaveURL(/\/expense\//);

    // A new tab has no history behind the expense.
    const direct = await context.newPage();
    await direct.setViewportSize({ width: 1500, height: 850 });
    await direct.goto(page.url());

    await expect(
      currentScreen(direct).getByRole("heading", { name: createExpenseLogTitle(2) }),
    ).toBeVisible();
    await expect(partyScreen(direct).getByRole("heading", { name: /Weekend trip/ })).toBeVisible();
    await new HomePage(direct).expectPartyVisible(otherPartyName);

    await partyScreen(direct).getByRole("button", { name: "Go Back" }).click();
    await expect(direct.getByText("Open a party to see it here.")).toBeVisible();
    await expect(direct).toHaveURL(/\/(\?.*)?$/);
  });
});
