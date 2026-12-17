import { expect, test } from "./harness/trizum.fixture";
import { NewTrizumPage } from "./pages/new-trizum.page";

test.describe("New trizum form", () => {
  test("keeps draft values when validation fails", async ({ harness, page }) => {
    const newTrizumPage = new NewTrizumPage(page);
    const description = "Only the description has been filled";

    await harness.goto("/new");
    await newTrizumPage.expectLoaded();
    await newTrizumPage.fillDescription(description);
    await newTrizumPage.next();

    await expect(page).toHaveURL(/\/new(?:\?.*)?$/);
    await expect(newTrizumPage.descriptionField).toHaveValue(description);
    await expect(page.getByText("Title is required")).toBeVisible();
    // Validation keeps the user on the form instead of opening the review.
    await expect(newTrizumPage.confirmSheet).toBeHidden();
  });

  test("requires the creator's name when the profile has none", async ({ harness, page }) => {
    const newTrizumPage = new NewTrizumPage(page);

    await harness.goto("/new");
    await newTrizumPage.expectLoaded();
    await newTrizumPage.nameField.fill("Nameless trip");
    await expect(newTrizumPage.creatorNameField).toHaveValue("");
    await newTrizumPage.next();

    await expect(page).toHaveURL(/\/new(?:\?.*)?$/);
    await expect(newTrizumPage.creatorNameField).toBeFocused();
    await expect(newTrizumPage.creatorNameField).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("A name for the participant is required")).toBeVisible();
    await expect(newTrizumPage.confirmSheet).toBeHidden();
    expect(Object.keys((await harness.readPartyList()).parties)).toEqual([]);

    await newTrizumPage.creatorNameField.fill("Sam");
    await newTrizumPage.selectCurrency("JPY");
    await newTrizumPage.save();

    await expect(page).toHaveURL(/\/party\/[^/?]+\?tab=expenses(?:&.*)?$/);
    await expect(page.getByRole("heading", { name: /Nameless trip/ })).toBeVisible();

    const partyList = await harness.readPartyList();

    // The blank profile keeps the creator's name for the next party.
    expect(partyList.username).toBe("Sam");
  });

  test("adds a friend typed without pressing Enter when creating", async ({ harness, page }) => {
    const newTrizumPage = new NewTrizumPage(page);

    await harness.goto("/new");
    await newTrizumPage.expectLoaded();
    await newTrizumPage.nameField.fill("Pending friend trip");
    await newTrizumPage.creatorNameField.fill("Morgan");
    await newTrizumPage.addFriendField.fill("Riley");
    await expect(newTrizumPage.friendNameFields).toHaveCount(1);
    await expect(newTrizumPage.friendNameFields).toHaveValue("Riley");
    await expect(newTrizumPage.addFriendField).toHaveValue("");

    await newTrizumPage.next();
    await newTrizumPage.expectReview({
      name: "Pending friend trip",
      participants: ["Morgan", "Riley"],
    });

    // Back closes the review and keeps the form as it was, ready to edit.
    await page.goBack();
    await expect(newTrizumPage.confirmSheet).toBeHidden();
    await expect(page).toHaveURL(/\/new(?:\?.*)?$/);
    await expect(newTrizumPage.nameField).toHaveValue("Pending friend trip");

    await newTrizumPage.save();

    await expect(page).toHaveURL(/\/party\/[^/?]+\?tab=expenses(?:&.*)?$/);
    await expect(page.getByRole("heading", { name: /Pending friend trip/ })).toBeVisible();

    const partyList = await harness.readPartyList();
    const [partyId] = Object.keys(partyList.parties);

    // The creator joined as themselves, so no "who are you?" step was needed.
    expect(Object.keys(partyList.participantInParties)).toEqual([partyId]);

    await harness.navigate(`/party/${partyId}/settings/participants`);
    const participantNames = page.getByRole("textbox", { name: /^Participant name$/ });
    await expect(participantNames).toHaveCount(2);

    const names = await Promise.all(
      (await participantNames.all()).map(async (field) => field.inputValue()),
    );

    expect([...names].sort()).toEqual(["Morgan", "Riley"]);
  });

  test("moves from your name to the friends on Enter", async ({ harness, page }) => {
    const newTrizumPage = new NewTrizumPage(page);

    await harness.goto("/new");
    await newTrizumPage.expectLoaded();
    await newTrizumPage.nameField.fill("Enter trip");
    await newTrizumPage.creatorNameField.fill("Avery");
    await newTrizumPage.creatorNameField.press("Enter");

    await expect(newTrizumPage.addFriendField).toBeFocused();
    await expect(newTrizumPage.confirmSheet).toBeHidden();
    await expect(page).toHaveURL(/\/new(?:\?.*)?$/);
  });

  test("keeps the emoji category highlighted across the gap above its heading", async ({
    harness,
    page,
  }) => {
    await harness.goto("/new");
    await new NewTrizumPage(page).expectLoaded();
    await page.getByRole("button", { name: "Symbol", exact: true }).click();

    const activities = page.getByRole("button", { name: "activities", exact: true });
    const travel = page.getByRole("button", { name: "travel & places" });
    const list = page.getByRole("list", { name: "Emoji list" });
    await activities.click();
    await expect(activities).toHaveAttribute("aria-current", "true");

    await list.evaluate((element) => element.scrollBy(0, -8));
    await expect(travel).toHaveAttribute("aria-current", "true");
    await list.evaluate((element) => element.scrollBy(0, 6));
    await expect(activities).toHaveAttribute("aria-current", "true");
  });
});
