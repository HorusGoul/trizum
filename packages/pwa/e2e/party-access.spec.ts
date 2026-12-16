import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.use({ viewport: { width: 320, height: 568 } });

test("sharing shows the party and edit access before anyone scans or shares", async ({
  harness,
  page,
}) => {
  const fixture = createPartyFixture();
  await harness.joinSeededParty({ fixture, participantName: defaultParticipants.alex.name });

  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Share party" }).click();

  const notice =
    "Anyone with the QR code or link can view and edit this party. Share only with your group.";

  const qr = page.getByRole("figure", { name: "Invite QR code" });
  const action = page.getByRole("button", { name: /^(Share party|Copy party link)$/ });

  await expect(page.getByRole("heading", { name: fixture.party.name, exact: true })).toBeInViewport(
    { ratio: 1 },
  );
  await expect(page.getByText(notice)).toBeInViewport({ ratio: 1 });
  await expect(qr).toBeInViewport({ ratio: 1 });
  await expect(qr).toHaveAccessibleDescription(notice);
  await expect(action).toBeInViewport({ ratio: 1 });
  await expect(action).toHaveAccessibleDescription(notice);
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

test("participant search has a compact accessible label and stays close to the list", async ({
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
  await search.fill("grace");
  await expect(page.getByRole("radio")).toHaveCount(1);
  await expect(page.getByRole("radio", { name: "Grace" })).toBeVisible();
});
