import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.use({ viewport: { width: 320, height: 568 } });

test.describe("party sharing", () => {
  test.use({ hasTouch: true });

  test("sharing shows the party and edit access before anyone scans or shares", async ({
    harness,
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined });
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (url: string) => sessionStorage.setItem("copied", url) },
      });
    });

    const fixture = createPartyFixture();

    const { partyId } = await harness.joinSeededParty({
      fixture,
      participantName: defaultParticipants.alex.name,
    });

    await expect(page.getByText("Welcome to the party, Alex!")).toBeVisible();

    const partyUrl = page.url();
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Share party" }).click();

    const sheet = page.getByRole("dialog", { name: "Share party" });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(partyUrl);

    const notice =
      "Anyone with the QR code or link can view and edit this party. Share only with your group.";

    const qr = sheet.getByRole("figure", { name: "Invite QR code" });
    const action = sheet.getByRole("button", { name: "Copy party link" });

    await expect(sheet.getByRole("button", { name: "Share party" })).toHaveCount(0);

    await expect(
      sheet.getByRole("heading", {
        name: `${fixture.party.symbol} ${fixture.party.name}`,
        exact: true,
      }),
    ).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByText(notice)).toBeInViewport({ ratio: 1 });
    await expect(qr).toBeInViewport({ ratio: 1 });
    await expect(qr).toHaveAccessibleDescription(notice);
    await expect(action).toBeInViewport({ ratio: 1 });
    await expect(action).toHaveAccessibleDescription(notice);

    await action.tap({ force: true });
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied")))
      .toContain(`/party/${partyId}?lang=`);
    await expect(sheet.getByRole("status")).toHaveText("Party link copied to clipboard!");
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(partyUrl);
    await page.getByRole("button", { name: "Menu", exact: true }).tap({ force: true });
    await expect(page.getByRole("menuitem", { name: "Share party" })).toBeVisible();
  });

  test("native sharing and copying use the same party invite", async ({ harness, page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", {
        value: async ({ url }: ShareData) => sessionStorage.setItem("shared", url ?? ""),
      });
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (url: string) => sessionStorage.setItem("copied", url) },
      });
    });

    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.alex.id,
    });

    await harness.gotoParty(partyId, "balances");
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Share party" }).click();

    const sheet = page.getByRole("dialog", { name: "Share party" });
    const share = sheet.getByRole("button", { name: "Share party" });
    const copy = sheet.getByRole("button", { name: "Copy party link" });

    await expect(share).toBeInViewport({ ratio: 1 });
    await expect(copy).toBeInViewport({ ratio: 1 });
    await share.click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("shared")))
      .toContain(`/party/${partyId}?lang=`);
    await expect(sheet.getByRole("status")).toHaveText("Party shared!");
    // Hit the center immediately, without waiting for an overlay to disappear.
    await copy.tap({ force: true });

    const shared = await page.evaluate(() => sessionStorage.getItem("shared"));
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("copied"))).toBe(shared);
    await page.goBack();
    await expect(sheet).toBeHidden();
    await page.getByRole("button", { name: "Menu", exact: true }).tap({ force: true });
    await expect(page.getByRole("menuitem", { name: "Share party" })).toBeVisible();
  });
});

test("leaving opens a confirmation with focus on Cancel and keeps access after cancellation", async ({
  harness,
  page,
}) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoParty(partyId);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Leave party" }).click();
  const dialog = page.getByRole("dialog", { name: /^Leave / });
  const cancel = dialog.getByRole("button", { name: "Cancel" });

  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/party/${partyId}(?:\\?|$)`));
  expect((await harness.readPartyList()).parties[partyId]).toBe(true);
});

test("Back dismisses Leave before navigating away from the party", async ({ harness, page }) => {
  const fixture = createPartyFixture();

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoHome();
  const homeUrl = page.url();
  await page.getByRole("link", { name: new RegExp(fixture.party.name) }).click();
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.click();
  const partyUrl = page.url();
  await page.getByRole("menuitem", { name: "Leave party" }).click();
  const dialog = page.getByRole("dialog", { name: /^Leave / });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(partyUrl);
  await expect(menu).toBeVisible();
  expect((await harness.readPartyList()).parties[partyId]).toBe(true);
  await page.goBack();
  await expect(page).toHaveURL(homeUrl);
});

test("joining keeps search close to the list and the new participant action in view", async ({
  harness,
  page,
}) => {
  const fixture = createPartyFixture();

  const { joinCode } = await harness.seedJoinableParty({
    ...fixture,
    party: {
      ...fixture.party,
      participants: {
        ...fixture.party.participants,
        drew: { id: "drew", name: "Drew" },
        ellis: { id: "ellis", name: "Ellis" },
        fran: { id: "fran", name: "Fran" },
        grace: { id: "grace", name: "Grace" },
      },
    },
  });

  await harness.navigate("/join");
  await page.getByLabel("Link or code").fill(joinCode);
  await page.getByRole("button", { name: "Join" }).click();
  const search = page.getByRole("searchbox", { name: "Search participants" });
  await expect(search).toHaveAttribute("placeholder", "Search participants");
  await expect(page.getByText("Search participants", { exact: true })).toHaveCount(0);

  const searchBox = await search.boundingBox();
  const listBox = await page.getByRole("radiogroup").boundingBox();

  if (!searchBox || !listBox) throw new Error("Missing participant search or list");
  const gap = listBox.y - searchBox.y - searchBox.height;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(10);

  const prompt = page.getByText("Not on the list?");
  const addSelf = page.getByRole("button", { name: "Join as someone new" });
  await expect(prompt).toBeInViewport({ ratio: 1 });
  await expect(addSelf).toBeInViewport({ ratio: 1 });

  await search.fill("grace");
  await expect(page.getByRole("radio")).toHaveCount(1);
  const grace = page.getByRole("radio", { name: "Grace" });
  await expect(grace).toBeVisible();
  await expect(addSelf).toBeInViewport({ ratio: 1 });

  await search.clear();
  await expect(page.getByRole("radio")).toHaveCount(7);
  await page.getByRole("radiogroup").getByText("Grace").click();
  await expect(grace).toBeChecked();
  await expect(prompt).toBeInViewport({ ratio: 1 });
  await expect(addSelf).toBeInViewport({ ratio: 1 });
  await addSelf.click();
  await expect(page.getByRole("dialog", { name: "Join as someone new" })).toBeVisible();
});

test("numbered namesakes stay readable and require confirmation on a narrow screen", async ({
  harness,
  page,
}) => {
  const fixture = createPartyFixture();
  const name = "Alexandra".repeat(5);
  const numbered = `${name} (2)`;

  const { joinCode } = await harness.seedJoinableParty({
    ...fixture,
    party: {
      ...fixture.party,
      participants: {
        first: { id: "first", name },
        second: { id: "second", name: numbered, importedAlias: name },
      },
    },
  });

  await harness.navigate("/join");
  await page.getByLabel("Link or code").fill(joinCode);
  await page.getByRole("button", { name: "Join" }).click();

  for (const label of [name, numbered]) {
    const row = page.getByRole("radiogroup").getByText(label, { exact: true });
    await expect(row).toBeVisible();
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await row.click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("This is me")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  }
});

for (const [width, height, count] of [
  [320, 568, 6],
  [1280, 720, 10],
] as const) {
  test(`keyboard selection keeps the whole participant above the join action at ${width}px`, async ({
    harness,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const fixture = createPartyFixture();

    const participants = Object.fromEntries(
      Array.from({ length: count - 2 }, (_, index) => {
        const id = `person-${index}`;

        return [id, { id, name: index === 1 ? "Long".repeat(12) : `Person ${index}` }];
      }),
    );

    const { joinCode } = await harness.seedJoinableParty({
      ...fixture,
      party: {
        ...fixture.party,
        participants: {
          ...participants,
          first: { id: "first", name: "Alex" },
          second: { id: "second", name: "Alex (2)", importedAlias: "Alex" },
        },
      },
    });

    await harness.navigate("/join");
    await page.getByLabel("Link or code").fill(joinCode);
    await page.getByRole("button", { name: "Join" }).click();

    const radios = page.getByRole("radio");
    const addSelf = page.getByRole("button", { name: "Join as someone new" });
    await expect(radios).toHaveCount(count);
    await radios.first().focus();

    for (let index = 1; index < count; index++) {
      await page.keyboard.press("ArrowDown");
      const radio = radios.nth(index);
      await expect(radio).toBeFocused();
      await expect(radio).toBeChecked();
      await expect(addSelf).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => {
          const bottom = await radio.evaluate(
            (el) => el.closest("label")!.getBoundingClientRect().bottom,
          );

          const top = await addSelf.evaluate((el) => el.parentElement!.getBoundingClientRect().top);

          return bottom - top;
        })
        .toBeLessThanOrEqual(1);
    }

    const back = page.getByRole("button", { name: "Go Back" });

    for (let index = count - 2; index >= 0; index--) {
      await page.keyboard.press("ArrowUp");
      const radio = radios.nth(index);
      await expect(radio).toBeFocused();
      await expect
        .poll(async () => {
          const top = await radio.evaluate(
            (el) => el.closest("label")!.getBoundingClientRect().top,
          );

          const bottom = await back.evaluate(
            (el) => el.parentElement!.getBoundingClientRect().bottom,
          );

          return top - Math.max(0, bottom);
        })
        .toBeGreaterThanOrEqual(-1);
    }
  });
}
