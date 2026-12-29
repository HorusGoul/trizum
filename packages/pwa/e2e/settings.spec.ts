import { generateAutomergeUrl, parseAutomergeUrl } from "@automerge/automerge-repo/slim";
import { mockPasswordSignIn } from "./harness/passwordSignIn";
import {
  activeDialog,
  activeMenu,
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
    await expect(screen.getByRole("link", { name: "Participants 3" })).toBeVisible();
    await expect(screen.getByRole("link", { name: "Expense templates" })).toBeVisible();
    await screen.getByRole("link", { name: /Weekend trip Party details/ }).click();
    await waitForNavigationComplete(page, `${settingsPath}/details`, { heading: "Party details" });

    const nameField = screen.getByLabel("Name", { exact: true });

    await nameField.fill(updatedPartyName);
    await screen.getByRole("button", { name: "Save" }).click();

    await expectSaveAndNavigationComplete(page, {
      expectedPath: settingsPath,
      toastText: "Party details saved!",
      heading: "Party Settings",
    });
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
    await screen.getByRole("link", { name: /Weekend trip Party details/ }).click();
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
    await screen.getByRole("link", { name: /^Participants\b/ }).click();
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
    await screen.getByRole("link", { name: /^Participants\b/ }).click();
    await waitForNavigationComplete(page, participantsPath, { heading: "Participants" });
    await expect(participants).toHaveCount(5);
    await expect(participants.nth(3)).toHaveValue("Morgan");
    await expect(participants.nth(4)).toHaveValue("Taylor");
    await expect(addFriend).toBeEmpty();
    await expect(friends).toHaveCount(0);
  });

  test("describes Archive and Restore with the participant's current name", async ({
    harness,
    page,
  }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    await harness.navigate(`/party/${partyId}/settings/participants`);

    const screen = activeScreen(page);
    const archive = screen.getByRole("button", { name: "Archive", exact: true });
    const restore = screen.getByRole("button", { name: "Restore", exact: true });

    await expect(archive).toHaveCount(3);
    await expect(archive.first()).toHaveAccessibleDescription("Alex");
    await expect(archive.nth(1)).toHaveAccessibleDescription("Blair");
    await archive.first().click();
    await expect(restore).toHaveAccessibleDescription("Alex");
    await restore.click();
    await screen.getByRole("textbox", { name: "Participant name" }).first().fill("Alexandra");
    await expect(archive.first()).toHaveAccessibleDescription("Alexandra");
    await archive.first().click();
    await expect(restore).toHaveAccessibleDescription("Alexandra");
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
    await expect(addFriend).toBeFocused();
    await expect(friend).toHaveCount(0);
    await expect(save).toBeHidden();
    await screen.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(required).toBeVisible();
    await expect(save).toBeHidden();
    await screen.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(required).toBeHidden();
    await addFriend.fill("Taylor");
    await friend.clear();
    await screen.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(
      screen.getByRole("button", { name: "Restore", exact: true }),
    ).toHaveAccessibleDescription("Alex");
    await expect(required).toBeVisible();
    await addFriend.fill("x".repeat(51));
    await expect(required).toBeHidden();
    await save.click();
    await expect(screen.getByText("Name must be less than 50 characters")).toBeVisible();
    await expect(friend).toBeFocused();
    await friend.fill("Morgan");
    await save.click();
    await expect(activeToast(page, "Participants saved!")).toBeVisible();
  });

  for (const origin of ["/", "/settings"] as const) {
    test(`returns to the same Profile after password sign-in from ${origin}`, async ({
      harness,
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 640 });
      const user = await mockPasswordSignIn(page);
      await harness.goto(origin);
      const screen = activeScreen(page);
      const profile = screen.getByRole("tab", { name: "Profile" });
      const panel = screen.getByRole("tabpanel", { name: "Profile" });

      if (origin === "/") {
        await profile.click();
        await expect(panel).toBeInViewport({ ratio: 1 });
        await panel.evaluate((node) => {
          node.scrollTop = 64;
        });
        await expect(panel).toHaveJSProperty("scrollTop", 64);
      }

      const content = origin === "/" ? panel : screen;
      await content.getByRole("link", { name: /^Sign in/ }).click();
      const dialog = activeDialog(page, "Sign in");
      const password = dialog.getByRole("button", { name: "Sign in with password" });
      await dialog.getByLabel("Email", { exact: true }).fill(user.email);
      await password.click();
      await dialog.getByLabel("Password", { exact: true }).fill("test-password");
      await password.click();

      await waitForNavigationComplete(page, origin, { heading: "Profile" });
      await expect(content.getByRole("link", { name: "Account " + user.email })).toBeVisible();

      if (origin === "/") {
        await expect(profile).toHaveAttribute("aria-selected", "true");
        await expect(profile).toBeInViewport();
        await expect(panel).toHaveJSProperty("scrollTop", 64);
        await expect(screen.getByRole("button", { name: "Go Back" })).toHaveCount(0);
      } else {
        await expect(profile).toHaveCount(0);
        await screen.getByRole("button", { name: "Go Back" }).click();
        await waitForNavigationComplete(page, "/");
      }
    });
  }

  test("uses standalone Profile for a sign-in link opened outside Home", async ({
    harness,
    page,
  }) => {
    await mockPasswordSignIn(page);
    await harness.goto("/");
    await activeScreen(page).getByRole("tab", { name: "Profile" }).click();
    await activeScreen(page)
      .getByRole("tabpanel", { name: "Profile" })
      .getByRole("link", { name: /^Sign in/ })
      .click();
    const dialog = activeDialog(page, "Sign in");
    await dialog.getByLabel("Email", { exact: true }).fill("alex@example.com");
    await page.route("**/api/auth/sign-in/magic-link", (route) =>
      route.fulfill({ json: { status: true } }),
    );
    const request = page.waitForRequest("**/api/auth/sign-in/magic-link");
    await dialog.getByRole("button", { name: "Email me a sign-in link" }).click();
    const callback = new URL((await request).postDataJSON().callbackURL, page.url());
    expect(callback.searchParams.get("returnTo")).toBe("/settings");
  });

  test("keeps Home usable with a missing photo and saves only edited profile fields", async ({
    harness,
    page,
  }) => {
    await page.clock.install();
    const avatarId = parseAutomergeUrl(generateAutomergeUrl()).documentId;
    await harness.seedPartyList({ username: "Maya", avatarId });
    const screen = activeScreen(page);
    await expect.poll(() => harness.getDocumentState(avatarId)).toBe("unavailable");

    // Run the offline document retries while Parties is selected.
    for (let attempt = 0; attempt < 12; attempt++) {
      await page.clock.fastForward(15000);
    }

    await expect(screen.getByRole("link", { name: "Create a Party" })).toBeVisible();
    await screen.getByRole("tab", { name: "Profile" }).click();
    const edit = screen.getByRole("button", { name: /Edit profile/ });
    await expect(edit.getByText("M", { exact: true })).toBeVisible();
    await edit.click();
    const dialog = activeDialog(page, "Edit profile");
    await expect(dialog.getByText("M", { exact: true })).toBeVisible();
    await harness.seedPartyList({ username: "Ada", avatarId });
    const save = dialog.getByRole("button", { name: "Save" });
    await expect(save).toBeEnabled();
    await dialog
      .locator('input[aria-label="Upload photo"]')
      .setInputFiles("public/pwa-192x192.png");
    await save.click();
    await expect(dialog).toBeHidden();
    await expect(edit).toContainText("Ada");
    await expect(edit.locator("img")).toBeVisible();
    expect((await harness.readPartyList()).username).toBe("Ada");
  });

  test("saving an unchanged profile closes it without overwriting a newer name", async ({
    harness,
    page,
  }) => {
    await harness.seedPartyList({ username: "Maya" });
    await harness.goto("/settings");
    const edit = activeScreen(page).getByRole("button", { name: /Edit profile/ });
    await edit.click();
    const dialog = activeDialog(page, "Edit profile");
    await expect(dialog.getByLabel("Username")).toHaveValue("Maya");
    await harness.seedPartyList({ username: "Ada" });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(edit).toContainText("Ada");
    expect((await harness.readPartyList()).username).toBe("Ada");
  });

  test("saving an untouched accent keeps a concurrent change", async ({ harness, page }) => {
    await harness.seedPartyList({ hue: 250 });
    await harness.goto("/settings");
    const accent = activeScreen(page).getByRole("button", { name: "Accent color" });
    await accent.click();
    await expect(activeDialog(page).getByRole("slider")).toHaveValue("250");
    await harness.seedPartyList({ hue: 100 });
    await activeDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(activeDialog(page)).toBeHidden();
    await accent.click();
    await expect(activeDialog(page).getByRole("slider")).toHaveValue("100");
  });

  test("edits a local profile from Home, validates drafts and cancels with Back", async ({
    harness,
    page,
  }) => {
    await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
    await harness.seedPartyList({ username: "Maya" });
    const screen = activeScreen(page);
    await screen.getByRole("tab", { name: "Profile" }).click();
    await expect(screen.getByRole("button", { name: "Go Back" })).toHaveCount(0);

    const signIn = screen
      .getByRole("tabpanel", { name: "Profile" })
      .getByRole("link", { name: /^Sign in/ });

    await expect(signIn).toBeVisible();

    const edit = screen.getByRole("button", { name: /Edit profile/ });
    await edit.press("Enter");
    const dialog = activeDialog(page, "Edit profile");
    const username = dialog.getByLabel("Username");
    const save = dialog.getByRole("button", { name: "Save" });
    await username.fill("  ");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Name is required")).toBeVisible();
    await username.fill("Maya Torres");
    await save.click();
    await expect(dialog).toBeHidden();
    await expect(edit).toContainText("Maya Torres");
    await expect(activeToast(page, "Settings saved")).toBeVisible();
    await edit.click();
    await expect(activeToast(page, "Settings saved")).toBeHidden({ timeout: 1500 });
    await username.fill("Discard this");
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(edit).toContainText("Maya Torres");
    await signIn.click();
    await expect(activeDialog(page, "Sign in")).toBeVisible();
    await page.getByRole("button", { name: "Close sign-in" }).click();
    await waitForNavigationComplete(page, "/", { heading: "Profile" });
    await expect(screen.getByRole("tab", { name: "Profile", selected: true })).toBeVisible();
    expect((await harness.readPartyList()).username).toBe("Maya Torres");
  });

  test("previews a photo, discards it on Cancel and keeps it after saving", async ({
    harness,
    page,
  }) => {
    await harness.seedPartyList({ username: "Maya" });
    await harness.goto("/settings");
    const edit = activeScreen(page).getByRole("button", { name: /Edit profile/ });
    const editor = activeDialog(page, "Edit profile");
    const upload = editor.locator('input[aria-label="Upload photo"]');
    const remove = editor.getByRole("button", { name: "Remove avatar" });
    const save = editor.getByRole("button", { name: "Save" });
    await edit.click();
    await upload.setInputFiles("public/pwa-192x192.png");
    await expect(remove).toBeVisible();
    await editor.getByRole("button", { name: "Cancel" }).click();
    await expect(editor).toBeHidden();
    await edit.click();
    await expect(remove).toHaveCount(0);
    await upload.setInputFiles("public/pwa-192x192.png");
    await save.click();
    await expect(editor).toBeHidden();
    await edit.click();
    await expect(remove).toBeVisible();
    await remove.click();
    await expect(remove).toHaveCount(0);
    await expect(save).toBeEnabled();
  });

  test("changes language at phone width and restores a cancelled accent", async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await harness.seedPartyList({ username: "Maya".repeat(12), hue: 250 });
    await harness.goto("/settings");
    const screen = activeScreen(page);
    await screen.getByRole("button", { name: "Accent color" }).click();
    const slider = activeDialog(page).getByRole("slider");
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("251");
    await activeDialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(activeDialog(page)).toBeHidden();
    await screen.getByRole("button", { name: "Accent color" }).click();
    await expect(slider).toHaveValue("250");
    const save = activeDialog(page).getByRole("button", { name: "Save" });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(activeDialog(page)).toBeHidden();
    await screen.getByRole("button", { name: /Language/ }).click();
    const options = page.getByRole("listbox");
    await expect(options.getByRole("option")).toHaveText(["System", "English", "Español"]);
    await options.getByRole("option", { name: "Español" }).click();
    await expect(options).toBeHidden();
    await expect(screen.getByRole("heading", { name: "Perfil", exact: true })).toBeVisible();
    await expect(screen.getByRole("switch", { name: "Abrir el último Grupo" })).not.toBeChecked();
    await expect(screen.getByRole("button", { name: /Idioma/ })).toContainText("Español");
    await screen.getByRole("button", { name: /Idioma/ }).click();
    await expect(options.getByRole("option")).toHaveText(["Sistema", "Inglés", "Español"]);
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await screen.getByRole("button", { name: /Apariencia/ }).click();
    await expect(options.getByRole("option")).toHaveText(["Automático", "Claro", "Oscuro"]);
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await screen.getByRole("link", { name: /Recibir pagos/ }).click();
    await expect(screen.getByRole("heading", { name: "Recibir pagos", exact: true })).toBeVisible();
    expect(await screen.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
});

test.describe("Profile on a small phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    colorScheme: "light",
    viewport: { width: 320, height: 640 },
  });

  test("keeps the accent sheet still throughout a diagonal touch drag", async ({
    page,
    harness,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "Continuous touch input uses the Chrome DevTools Protocol.",
    );
    await harness.seedPartyList({ hue: 180 });
    await harness.goto("/settings");
    await activeScreen(page).getByRole("button", { name: "Accent color" }).tap();
    const dialog = activeDialog(page);
    const slider = dialog.getByRole("slider");
    const save = dialog.getByRole("button", { name: "Save" });
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    await cancel.tap({ trial: true });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(save).toBeEnabled();
    await expect(slider).toHaveValue("180");
    const saveBox = await save.boundingBox();
    const cancelBox = await cancel.boundingBox();
    const thumb = await slider.boundingBox();

    if (!saveBox || !cancelBox || !thumb) throw new Error("Missing accent controls");
    expect(saveBox.width).toBeGreaterThan(260);
    expect(cancelBox.width).toEqual(saveBox.width);
    expect(cancelBox.y).toBeGreaterThanOrEqual(saveBox.y + saveBox.height);
    const session = await page.context().newCDPSession(page);
    const x = thumb.x + thumb.width / 2;
    const y = thumb.y + thumb.height / 2;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (const delta of [15, 30, 45, 60, 75]) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + delta, y: y + delta }],
      });
    }

    await expect(slider).not.toHaveValue("180");
    expect((await save.boundingBox())?.y).toBeCloseTo(saveBox.y, 0);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const hue = await slider.inputValue();
    await save.tap();
    await expect(dialog).toBeHidden();
    await activeScreen(page).getByRole("button", { name: "Accent color" }).tap();
    await expect(slider).toHaveValue(hue);
  });

  test("reports an offline update check and lets the user retry", async ({ harness, page }) => {
    await harness.goto("/settings");
    const check = activeScreen(page).getByRole("button", { name: "Check for updates" });
    await expect(check).toBeVisible();
    await page.context().setOffline(true);
    // The offline notice moves the Support rows on compact screens.
    await expect(
      activeScreen(page).getByRole("status").filter({ hasText: "Working offline" }),
    ).toBeVisible();
    await activeScreen(page).evaluate(async (screen) => {
      await Promise.allSettled(
        screen
          .getAnimations({ subtree: true })
          .filter((animation) => animation instanceof CSSTransition)
          .map((animation) => animation.finished),
      );
    });
    await check.scrollIntoViewIfNeeded();
    await expect(check).toBeInViewport({ ratio: 0.95 });
    await check.tap();
    await expect(activeToast(page, "Failed to check for updates")).toBeVisible();
    await expect(check).toBeEnabled();
  });

  test("opens Account in Spanish and returns to a separate local identity", async ({
    harness,
    page,
  }) => {
    const user = {
      id: "profile-test",
      name: "Account name",
      email: "maya.with.a.long.email.address@example.com",
      emailVerified: true,
      image: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await page.route("**/api/auth/get-session**", (route) =>
      route.fulfill({ json: { user, session: { userId: user.id } } }),
    );
    await page.route("**/api/auth/list-accounts", (route) =>
      route.fulfill({ json: [{ providerId: "apple" }, { providerId: "credential" }] }),
    );
    await harness.seedPartyList({ username: "Maya", locale: "es" });
    const { partyListId } = await harness.readPartyList();
    await page.route("**/api/cloud-sync/settings", (route) =>
      route.fulfill({
        json: { settings: { partyListDocumentId: partyListId, updatedAt: Date.now() } },
      }),
    );
    await harness.gotoHome();
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--safe-area-inset-top", "44px");
      document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px");
    });
    const screen = activeScreen(page);
    await expect(screen.getByRole("tab", { name: "Grupos", selected: true })).toBeVisible();
    const profileTab = screen.getByRole("tab", { name: "Perfil" });
    await profileTab.tap();
    const profile = screen.getByRole("button", { name: /Maya Editar perfil/ });
    await expect(profile).toBeVisible();

    const account = screen
      .getByRole("tabpanel", { name: "Perfil" })
      .getByRole("link", { name: /Cuenta/ });

    await account.tap();
    const title = screen.getByRole("heading", { name: "Cuenta", level: 1 });
    await expect(title).toBeVisible();
    await expect(screen.getByText(user.email)).toBeVisible();
    await expect(screen.getByText("Conectado", { exact: true })).toBeVisible();
    await expect(screen.getByText("Enviar un enlace para restablecer la contraseña")).toBeVisible();
    expect(await title.evaluate((node) => node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
      44,
    );
    expect(await screen.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await screen.getByRole("button", { name: "Volver" }).tap();
    await expect(profile).toBeVisible();
    await expect(profileTab).toHaveAttribute("aria-selected", "true");
    await expect(account).toContainText(user.email);
  });

  test("saves launch behavior and keeps privacy and Premium accessible while signed out", async ({
    harness,
    page,
  }) => {
    await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
    await harness.goto("/settings");
    const screen = activeScreen(page);
    const startup = screen.getByRole("switch", { name: "Open last party" });
    await expect(startup).not.toBeChecked();
    await screen.getByText("Open last party", { exact: true }).tap();
    await expect(startup).toBeChecked();
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
    await page.reload();
    await expect(startup).toBeChecked();
    await startup.press("Space");
    await expect(startup).not.toBeChecked();
    const dialog = activeDialog(page);
    await screen.getByRole("button", { name: "Privacy" }).tap();
    await expect(dialog.getByText("Share usage analytics")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).tap();
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
    await screen.getByRole("button", { name: "Premium" }).tap();
    await expect(dialog.getByText("Premium in the mobile app")).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(screen.getByRole("link", { name: /Sign in/ })).toBeVisible();
  });
});
