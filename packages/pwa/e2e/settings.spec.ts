import {
  createCreatorOnlyPartyFixture,
  createPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.describe("Settings forms", () => {
  test("saves party details from their own subsection", async ({ harness, page }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const updatedPartyName = "Updated weekend trip";

    await harness.navigate(`/party/${seededParty.partyId}`);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Party Settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Party", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "People", level: 2 })).toBeVisible();
    await page
      .getByRole("link", { name: /Weekend trip Party title, description and icon/ })
      .click();
    await expect(page.getByRole("heading", { name: "Party details" })).toBeVisible();

    const nameField = page.getByLabel("Name", { exact: true });

    await nameField.fill(updatedPartyName);
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Party details saved!")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}/settings(?:\\?.*)?$`));

    await page.getByRole("button", { name: "Go Back" }).click();
    await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}(?:\\?.*)?$`));

    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page.getByRole("link", { name: /Updated weekend trip/ }).click();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(updatedPartyName);
  });

  test("keeps party details draft values when validation fails", async ({ harness, page }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const draftDescription = "Keep this description after a failed save";

    await harness.navigate(`/party/${seededParty.partyId}/settings`);
    await expect(page.getByRole("heading", { name: "Party Settings" })).toBeVisible();
    await page
      .getByRole("link", { name: /Weekend trip Party title, description and icon/ })
      .click();

    const nameField = page.getByLabel("Name", { exact: true });
    const descriptionField = page.getByLabel("Description");

    await descriptionField.fill(draftDescription);
    await nameField.fill("");
    await nameField.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());

    await expect(page).toHaveURL(
      new RegExp(`/party/${seededParty.partyId}/settings/details(?:\\?.*)?$`),
    );
    await expect(descriptionField).toHaveValue(draftDescription);
    await expect(page.getByText("Title is required")).toBeVisible();
  });

  test("rejects duplicate renames and pasted names without losing edits", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const settingsPath = `/party/${partyId}/settings`;
    const participantsLink = page.getByRole("link", { name: /^Participants\b/ });
    await harness.navigate(settingsPath);
    await participantsLink.click();
    await expect(page).toHaveURL(`${settingsPath}/participants`);
    const people = page.getByRole("textbox", { name: "Participant name", exact: true });
    const friends = page.getByRole("textbox", { name: "Friend name", exact: true });
    const save = page.getByRole("button", { name: "Save", exact: true });
    const error = page.getByRole("alert").filter({ hasText: "Add an initial or last name" });
    const firstName = await people.first().inputValue();
    const renamed = people.nth(1);
    await renamed.fill(firstName.toUpperCase());
    await save.click();
    await expect(error).toBeFocused();
    await expect(error).toContainText(firstName.toUpperCase());
    await renamed.fill("Robin");
    await expect(error).toBeHidden();

    await page.getByRole("textbox", { name: "Add a friend" }).fill("Taylor, Taylor");
    await save.click();
    await expect(error).toContainText("Taylor");
    await expect(renamed).toHaveValue("Robin");
    await expect(friends).toHaveCount(2);
    await friends.last().fill("Taylor B");
    await expect(error).toBeHidden();
    await save.click();
    await expect(page.getByText("Participants saved!")).toBeVisible();

    // The toast can appear before the browser finishes going back to settings.
    await expect(page).toHaveURL(settingsPath);
    await participantsLink.click();
    await expect(page).toHaveURL(`${settingsPath}/participants`);
    await expect(people).toHaveCount(5);
    await expect(friends).toHaveCount(0);
    const savedNames = await Promise.all((await people.all()).map((person) => person.inputValue()));
    expect(savedNames).toEqual(
      expect.arrayContaining(["Alex", "Casey", "Robin", "Taylor", "Taylor B"]),
    );
  });

  test("saves every new participant including the name still being typed", async ({
    harness,
    page,
  }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${seededParty.partyId}`);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page
      .getByRole("link", { name: /Participants Add, edit, and archive participants/ })
      .click();
    await expect(page.getByRole("heading", { name: "Participants" })).toBeVisible();

    const addFriend = page.getByRole("textbox", { name: "Add a friend" });
    const friends = page.getByRole("textbox", { name: "Friend name" });

    const participants = page.getByRole("textbox", { name: "Participant name" });
    await expect(participants.nth(0)).toHaveValue("Alex");
    await expect(participants.nth(1)).toHaveValue("Blair");
    await expect(participants.nth(2)).toHaveValue("Casey");
    await addFriend.fill("Taylor, Riley");
    await expect(friends.first()).toHaveValue("Taylor");
    await expect(friends.last()).toHaveValue("Riley");
    await page.getByRole("button", { name: "Remove Riley" }).click();
    await addFriend.fill(" Morgan ");
    await expect(friends.last()).toBeFocused();
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Participants saved!")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}/settings(?:\\?.*)?$`));

    await page.getByRole("button", { name: "Go Back" }).click();
    await expect(page).toHaveURL(new RegExp(`/party/${seededParty.partyId}(?:\\?.*)?$`));

    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page
      .getByRole("link", { name: /Participants Add, edit, and archive participants/ })
      .click();
    await expect(page.getByRole("textbox", { name: "Participant name" })).toHaveCount(5);
    await expect(participants.nth(3)).toHaveValue("Morgan");
    await expect(participants.nth(4)).toHaveValue("Taylor");
    await expect(addFriend).toBeEmpty();
    await expect(friends).toHaveCount(0);
  });

  test("requires a valid replacement when archiving the last participant", async ({
    harness,
    page,
  }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createCreatorOnlyPartyFixture(),
      memberParticipantId: defaultParticipants.alex.id,
    });

    await harness.navigate(`/party/${seededParty.partyId}/settings/participants`);

    const save = page.getByRole("button", { name: "Save" });
    const addFriend = page.getByRole("textbox", { name: "Add a friend" });
    const friend = page.getByRole("textbox", { name: "Friend name" });
    const required = page.getByText("At least one participant is required");

    await addFriend.fill("   ");
    await expect(save).toBeHidden();
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(required).toBeVisible();
    await expect(save).toBeHidden();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(required).toBeHidden();
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await addFriend.fill("x".repeat(51));
    await expect(required).toBeHidden();
    await save.click();
    await expect(page.getByText("Name must be less than 50 characters")).toBeVisible();
    await expect(friend).toBeFocused();
    await friend.fill("Morgan");
    await save.click();
    await expect(page.getByText("Participants saved!")).toBeVisible();
  });

  test("returns from user settings after saving", async ({ harness, page }) => {
    const updatedUsername = "Saved Harness User";

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
    });
    await harness.navigate("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    const usernameField = page.getByLabel("Username");

    await usernameField.fill(updatedUsername);
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Settings saved")).toBeVisible();
    await expect(page).toHaveURL(/\/(?:\?.*)?$/);

    await harness.navigate("/settings");
    await expect(page.getByLabel("Username")).toHaveValue(updatedUsername);
  });

  test("keeps user settings draft values when validation fails", async ({ harness, page }) => {
    const draftPhoneNumber = "+34612345678";

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
    });
    await harness.navigate("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    const usernameField = page.getByLabel("Username");
    await page.getByRole("button", { name: /Add payment method/ }).click();
    await page.getByRole("menuitem", { name: "Bizum", exact: true }).click();
    const phoneField = page.getByRole("textbox", { name: "Bizum", exact: true });

    await phoneField.fill(draftPhoneNumber);
    await usernameField.fill("");
    await usernameField.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());

    await expect(page).toHaveURL(/\/settings(?:\?.*)?$/);
    await expect(page.getByRole("button", { name: "Bizum actions", exact: true })).toContainText(
      draftPhoneNumber,
    );
    await expect(page.getByText("A name for the participant is required")).toBeVisible();
  });
});
