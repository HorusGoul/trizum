import { expect, test } from "./harness/trizum.fixture";
import { NewTrizumPage } from "./pages/new-trizum.page";

test.describe("New trizum form", () => {
  test("keeps draft values when validation fails", async ({ harness, page }) => {
    const newTrizumPage = new NewTrizumPage(page);
    const description = "Only the description has been filled";

    await harness.goto("/new");
    await newTrizumPage.expectLoaded();
    await newTrizumPage.fillDescription(description);
    await newTrizumPage.save();

    await expect(page).toHaveURL(/\/new(?:\?.*)?$/);
    await expect(newTrizumPage.descriptionField).toHaveValue(description);
    await expect(page.getByText("Title is required")).toBeVisible();
  });

  test("adds the name still typed in the friend field when creating", async ({ harness, page }) => {
    const newTrizumPage = new NewTrizumPage(page);

    await harness.goto("/new");
    await newTrizumPage.expectLoaded();
    await newTrizumPage.nameField.fill("Pending friend trip");
    await newTrizumPage.creatorNameField.fill("Morgan");
    await newTrizumPage.friendNameField.fill("Riley");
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
});
