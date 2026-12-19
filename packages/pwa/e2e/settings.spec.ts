import type { Page } from "@playwright/test";
import {
  activeMenu,
  activeOverlay,
  activeScreen,
  activeToast,
  expectSaveAndNavigationComplete,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import {
  createCreatorOnlyPartyFixture,
  createPartyFixture,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

async function trackSounds(page: Page) {
  // Count attempts even on browsers with no audio output device. A failed
  // constructor keeps the next cue observable instead of reusing a context.
  await page.addInitScript(() => {
    Object.defineProperty(window, "AudioContext", {
      value: class {
        constructor() {
          performance.mark("sound-attempt");
          throw new Error("Audio unavailable");
        }
      },
    });
  });

  return async function takeSoundCount() {
    return page.evaluate(() => {
      const count = performance.getEntriesByName("sound-attempt").length;
      performance.clearMarks("sound-attempt");

      return count;
    });
  };
}

test.describe("Settings forms", () => {
  test("saves party details from their own subsection", async ({ harness, page }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);
    const menu = activeMenu(page);
    const updatedPartyName = "Updated weekend trip";
    const partyPath = `/party/${seededParty.partyId}`;
    const settingsPath = `${partyPath}/settings`;

    await harness.navigate(partyPath);
    await screen.getByRole("button", { name: "Menu" }).click();
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await waitForNavigationComplete(page, settingsPath, { heading: "Party Settings" });
    await expect(screen.getByRole("heading", { name: "Party", level: 2 })).toBeVisible();
    await expect(screen.getByRole("heading", { name: "People", level: 2 })).toBeVisible();
    await screen
      .getByRole("link", { name: /Weekend trip Party title, description and icon/ })
      .click();
    await waitForNavigationComplete(page, `${settingsPath}/details`, { heading: "Party details" });

    const nameField = screen.getByLabel("Name", { exact: true });

    await nameField.fill(updatedPartyName);
    await screen.getByRole("button", { name: "Save" }).click();

    await expectSaveAndNavigationComplete(page, {
      expectedPath: settingsPath,
      toastText: "Party details saved!",
      heading: "Party Settings",
    });

    await screen.getByRole("button", { name: "Go Back" }).click();
    await waitForNavigationComplete(page, partyPath);

    await screen.getByRole("button", { name: "Menu" }).click();
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await waitForNavigationComplete(page, settingsPath, { heading: "Party Settings" });
    await screen.getByRole("link", { name: /Updated weekend trip/ }).click();
    await waitForNavigationComplete(page, `${settingsPath}/details`, { heading: "Party details" });
    await expect(screen.getByLabel("Name", { exact: true })).toHaveValue(updatedPartyName);
  });

  test("keeps party details draft values when validation fails", async ({ harness, page }) => {
    const seededParty = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);
    const draftDescription = "Keep this description after a failed save";
    const detailsPath = `/party/${seededParty.partyId}/settings/details`;

    await harness.navigate(`/party/${seededParty.partyId}/settings`);
    await expect(screen.getByRole("heading", { name: "Party Settings" })).toBeVisible();
    await screen
      .getByRole("link", { name: /Weekend trip Party title, description and icon/ })
      .click();
    await waitForNavigationComplete(page, detailsPath, { heading: "Party details" });

    const nameField = screen.getByLabel("Name", { exact: true });
    const descriptionField = screen.getByLabel("Description");

    await descriptionField.fill(draftDescription);
    await nameField.fill("");
    await nameField.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());

    await expect(page).toHaveURL(new RegExp(`${detailsPath}(?:\\?.*)?$`));
    await expect(descriptionField).toHaveValue(draftDescription);
    await expect(screen.getByText("Title is required")).toBeVisible();
  });

  test("rejects duplicate renames and pasted names without losing edits", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);
    const settingsPath = `/party/${partyId}/settings`;
    const participantsPath = `${settingsPath}/participants`;
    const participantsLink = screen.getByRole("link", { name: /^Participants\b/ });
    await harness.navigate(settingsPath);
    await participantsLink.click();
    await waitForNavigationComplete(page, participantsPath, { heading: "Participants" });
    const people = screen.getByRole("textbox", { name: "Participant name", exact: true });
    const friends = screen.getByRole("textbox", { name: "Friend name", exact: true });
    const save = screen.getByRole("button", { name: "Save", exact: true });
    const error = screen.getByRole("alert").filter({ hasText: "Add an initial or last name" });
    const firstName = await people.first().inputValue();
    const renamed = people.nth(1);
    await renamed.fill(firstName.toUpperCase());
    await save.click();
    await expect(error).toBeFocused();
    await expect(error).toContainText(firstName.toUpperCase());
    await renamed.fill("Robin");
    await expect(error).toBeHidden();

    await screen.getByRole("textbox", { name: "Add a friend" }).fill("Taylor, Taylor");
    await save.click();
    await expect(error).toContainText("Taylor");
    await expect(renamed).toHaveValue("Robin");
    await expect(friends).toHaveCount(2);
    await friends.last().fill("Taylor B");
    await expect(error).toBeHidden();
    await save.click();
    await expectSaveAndNavigationComplete(page, {
      expectedPath: settingsPath,
      toastText: "Participants saved!",
      heading: "Party Settings",
    });

    await participantsLink.click();
    await waitForNavigationComplete(page, participantsPath, { heading: "Participants" });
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

    const screen = activeScreen(page);
    const menu = activeMenu(page);
    const partyPath = `/party/${seededParty.partyId}`;
    const settingsPath = `${partyPath}/settings`;
    const participantsPath = `${settingsPath}/participants`;

    await harness.navigate(partyPath);
    await screen.getByRole("button", { name: "Menu" }).click();
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await waitForNavigationComplete(page, settingsPath, { heading: "Party Settings" });
    await screen
      .getByRole("link", { name: /Participants Add, edit, and archive participants/ })
      .click();
    await waitForNavigationComplete(page, participantsPath, { heading: "Participants" });

    const addFriend = screen.getByRole("textbox", { name: "Add a friend" });
    const friends = screen.getByRole("textbox", { name: "Friend name" });

    const participants = screen.getByRole("textbox", { name: "Participant name" });
    await expect(participants.nth(0)).toHaveValue("Alex");
    await expect(participants.nth(1)).toHaveValue("Blair");
    await expect(participants.nth(2)).toHaveValue("Casey");
    await addFriend.fill("Taylor, Riley");
    await expect(friends.first()).toHaveValue("Taylor");
    await expect(friends.last()).toHaveValue("Riley");
    await screen.getByRole("button", { name: "Remove Riley" }).click();
    await addFriend.fill(" Morgan ");
    await expect(friends.last()).toBeFocused();
    await screen.getByRole("button", { name: "Save" }).click();

    await expectSaveAndNavigationComplete(page, {
      expectedPath: settingsPath,
      toastText: "Participants saved!",
      heading: "Party Settings",
    });

    await screen.getByRole("button", { name: "Go Back" }).click();
    await waitForNavigationComplete(page, partyPath);

    await screen.getByRole("button", { name: "Menu" }).click();
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await waitForNavigationComplete(page, settingsPath, { heading: "Party Settings" });
    await screen
      .getByRole("link", { name: /Participants Add, edit, and archive participants/ })
      .click();
    await waitForNavigationComplete(page, participantsPath, { heading: "Participants" });
    await expect(participants).toHaveCount(5);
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

    const screen = activeScreen(page);
    await harness.navigate(`/party/${seededParty.partyId}/settings/participants`);

    const save = screen.getByRole("button", { name: "Save" });
    const addFriend = screen.getByRole("textbox", { name: "Add a friend" });
    const friend = screen.getByRole("textbox", { name: "Friend name" });
    const required = screen.getByText("At least one participant is required");

    await addFriend.fill("   ");
    await expect(save).toBeHidden();
    await screen.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(required).toBeVisible();
    await expect(save).toBeHidden();
    await screen.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(required).toBeHidden();
    await screen.getByRole("button", { name: "Archive", exact: true }).click();
    await addFriend.fill("x".repeat(51));
    await expect(required).toBeHidden();
    await save.click();
    await expect(screen.getByText("Name must be less than 50 characters")).toBeVisible();
    await expect(friend).toBeFocused();
    await friend.fill("Morgan");
    await save.click();
    await expect(activeToast(page, "Participants saved!")).toBeVisible();
  });

  for (const profile of ["Subtle", "Expressive"]) {
    test(`${profile} confirms a changed selection once and respects mute`, async ({
      harness,
      page,
    }) => {
      const takeSoundCount = await trackSounds(page);
      const screen = activeScreen(page);
      await harness.goto("/settings");

      if (profile === "Expressive") {
        await screen.getByText("Expressive", { exact: true }).click();
        expect(await takeSoundCount()).toBe(1);
      }

      const language = screen.getByRole("button", { name: /Language$/ });
      const options = activeOverlay(page, "listbox");
      const openSounds = profile === "Expressive" ? 1 : 0;
      await language.click();
      await expect(options).toBeVisible();
      expect(await takeSoundCount()).toBe(openSounds);
      await options.getByRole("option", { name: "Español" }).click();
      await expect(language).toContainText("Español");
      expect(await takeSoundCount()).toBe(1);

      await language.press("Enter");
      await expect(options).toBeVisible();
      expect(await takeSoundCount()).toBe(openSounds);
      await options.getByRole("option", { name: "Español" }).press("Enter");
      await expect(options).toBeHidden();
      expect(await takeSoundCount()).toBe(0);

      await screen.getByRole("button", { name: "Mute sound effects", exact: true }).click();
      await language.click();
      await options.getByRole("option", { name: "English" }).click();
      await expect(language).toContainText("English");
      expect(await takeSoundCount()).toBe(0);
    });

    test(`${profile} controls navigation feedback and a successful save plays one cue`, async ({
      harness,
      page,
    }) => {
      const takeSoundCount = await trackSounds(page);

      const { partyId } = await harness.seedJoinedParty({
        fixture: createPartyFixture(),
        memberParticipantId: defaultParticipants.blair.id,
      });

      const screen = activeScreen(page);
      const navigationSounds = profile === "Expressive" ? 1 : 0;

      if (profile === "Expressive") {
        await harness.navigate("/settings");
        await screen.getByText("Expressive", { exact: true }).click();
        await expect(screen.getByRole("radio", { name: profile })).toBeChecked();
      }

      await harness.goto("/");
      await screen.getByRole("link", { name: "Weekend trip" }).click();
      await waitForNavigationComplete(page, `/party/${partyId}`);
      expect(await takeSoundCount()).toBe(navigationSounds);

      for (const name of ["Balances", "Expenses"]) {
        const tab = screen.getByRole("tab", { name });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
        expect(await takeSoundCount()).toBe(navigationSounds);
      }

      await screen.getByRole("button", { name: "Menu" }).click();
      expect(await takeSoundCount()).toBe(navigationSounds);
      await activeMenu(page).getByRole("menuitem", { name: "Settings" }).click();
      expect(await takeSoundCount()).toBe(navigationSounds);
      await screen
        .getByRole("link", { name: /Weekend trip Party title, description and icon/ })
        .click();
      expect(await takeSoundCount()).toBe(navigationSounds);
      const name = screen.getByLabel("Name", { exact: true });
      await name.fill("");
      await name.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());
      await expect(screen.getByText("Title is required")).toBeVisible();
      expect(await takeSoundCount()).toBe(0);

      await name.fill("Long weekend");
      await screen.getByRole("button", { name: "Save" }).click();
      await expectSaveAndNavigationComplete(page, {
        expectedPath: `/party/${partyId}/settings`,
        toastText: "Party details saved!",
        heading: "Party Settings",
      });
      expect(await takeSoundCount()).toBe(1);

      await screen.getByRole("button", { name: "Go Back" }).click();
      await waitForNavigationComplete(page, `/party/${partyId}`);
      expect(await takeSoundCount()).toBe(navigationSounds);
    });
  }

  test("sound effects remember mute and the last audible level without saving the form", async ({
    harness,
    page,
  }) => {
    await harness.goto("/settings");

    const screen = activeScreen(page);
    const volume = screen.getByRole("slider", { name: "Sound effects" });
    const unmute = screen.getByRole("button", { name: "Unmute sound effects" });

    await expect(volume).toHaveAttribute("aria-valuetext", "30%");
    const subtle = screen.getByRole("radio", { name: "Subtle" });
    const expressive = screen.getByRole("radio", { name: "Expressive" });
    await expect(subtle).toBeChecked();
    await subtle.press("ArrowRight");
    await expect(expressive).toBeChecked();
    await volume.press("ArrowRight");
    await expect(volume).toHaveAttribute("aria-valuetext", "31%");
    await screen.getByRole("button", { name: "Mute sound effects", exact: true }).click();
    await expect(volume).toHaveAttribute("aria-valuetext", "0%");
    await expect(screen.getByRole("button", { name: "Save" })).toBeHidden();

    await harness.goto("/settings");
    await expect(expressive).toBeChecked();
    await expect(unmute).toBeVisible();
    await expressive.press("ArrowLeft");
    await expect(subtle).toBeChecked();
    await expect(volume).toHaveAttribute("aria-valuetext", "0%");
    await unmute.click();
    await expect(volume).toHaveAttribute("aria-valuetext", "31%");

    await volume.press("Home");
    await expect(unmute).toBeVisible();
    await volume.press("End");
    await expect(volume).toHaveAttribute("aria-valuetext", "100%");
    await expect(unmute).toBeHidden();
  });

  test("returns from user settings after saving", async ({ harness, page }) => {
    const screen = activeScreen(page);
    const updatedUsername = "Saved Harness User";

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
    });
    await harness.navigate("/settings");
    await expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();

    const usernameField = screen.getByLabel("Username");

    await usernameField.fill(updatedUsername);
    await screen.getByRole("button", { name: "Save" }).click();

    await expectSaveAndNavigationComplete(page, {
      expectedPath: "/",
      toastText: "Settings saved",
    });

    await harness.navigate("/settings");
    await expect(screen.getByLabel("Username")).toHaveValue(updatedUsername);
  });

  test("keeps user settings draft values when validation fails", async ({ harness, page }) => {
    const screen = activeScreen(page);
    const menu = activeMenu(page);
    const draftPhoneNumber = "+34612345678";

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
    });
    await harness.navigate("/settings");
    await expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();

    const usernameField = screen.getByLabel("Username");
    await screen.getByRole("button", { name: /Add payment method/ }).click();
    await menu.getByRole("menuitem", { name: "Bizum", exact: true }).click();
    const phoneField = screen.getByRole("textbox", { name: "Bizum", exact: true });

    await phoneField.fill(draftPhoneNumber);
    await usernameField.fill("");
    await usernameField.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());

    await expect(page).toHaveURL(/\/settings(?:\?.*)?$/);
    await expect(screen.getByRole("button", { name: "Bizum actions", exact: true })).toContainText(
      draftPhoneNumber,
    );
    await expect(screen.getByText("A name for the participant is required")).toBeVisible();
  });
});
