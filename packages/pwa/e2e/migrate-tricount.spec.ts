import { activeScreen } from "./harness/activeScreen";
import { createImbalancedPartyFixture } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test("validates before lookup and lets people correct an unavailable link in place", async ({
  harness,
  page,
}) => {
  const keys: string[] = [];
  await page.route("**/api/migrate?*", async (route) => {
    keys.push(new URL(route.request().url()).searchParams.get("key") ?? "");
    await route.fulfill({ status: 500, json: { error: "Private upstream error", data: {} } });
  });
  await harness.goto("/migrate/tricount");
  const field = page.getByLabel("Tricount URL or key");
  await field.fill("not a tricount invite");
  await expect(page.getByText(/Paste a valid Tricount/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview party" })).toBeDisabled();
  const message = "Join my trip: https://tricount.com/abc123";
  await field.fill(message);
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Couldn’t open this link");
  await expect(page.getByText("Private upstream error")).toHaveCount(0);
  await expect(field).toHaveValue(message);
  await field.fill("https://tricount.com/corrected456");
  await page.getByRole("button", { name: "Preview party" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(keys).toEqual(["abc123", "corrected456"]);
});

test("keeps the identity chosen during import through an attachment timeout and reload", async ({
  harness,
  page,
}) => {
  const data = {
    ...createImbalancedPartyFixture(),
    photos: [{ id: "receipt", url: "https://fixture.invalid/receipt" }],
  };

  await page.clock.install();
  let downloads = 0;
  await page.route("**/api/migrate?*", (route) => route.fulfill({ json: data }));
  await page.route("https://fixture.invalid/receipt", () => {
    // Leave the download pending until the client aborts it.
    downloads++;
  });
  await harness.goto("/migrate/tricount");
  const field = page.getByLabel("Tricount URL or key");
  await field.fill("trip123");
  await field.press("Enter");
  const review = page.getByRole("dialog", { name: "Review import" });
  await expect(review.getByText(data.party.name)).toBeVisible();
  await expect(review.getByText("Alex, Blair, Casey")).toBeVisible();
  await expect(review.getByText("EUR")).toBeVisible();
  expect(downloads).toBe(0);
  await review.getByRole("button", { name: "Import party" }).click();
  const progress = page.getByRole("heading", { name: "Importing from Tricount" });
  await expect(progress).toBeVisible();
  await expect(page.getByRole("progressbar")).toBeVisible();
  await page.getByText("Alex", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Alex" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Join as Alex" })).toBeDisabled();
  await page.goBack();
  await expect(progress).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(review.getByRole("alert")).toContainText("turn off attachments");
  expect(downloads).toBe(1);
  await review.getByText("Import attachments", { exact: false }).click();

  await expect(review.getByRole("checkbox")).not.toBeChecked();
  await review.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Alex" })).toBeChecked();
  await page.getByRole("button", { name: "Join as Alex" }).click();
  await expect(page.getByText("Cabin groceries")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Cabin groceries")).toBeVisible();
  expect(Object.values((await harness.readPartyList()).participantInParties)).toEqual([
    "participant-alex",
  ]);
  expect(downloads).toBe(1);
});

test("blocks Back during lookup and retries a stalled preview without retyping", async ({
  harness,
  page,
}) => {
  const fixture = createImbalancedPartyFixture();
  await page.clock.install();

  const keys: string[] = [];
  await page.route("**/api/migrate?*", async (route) => {
    keys.push(new URL(route.request().url()).searchParams.get("key") ?? "");

    // Only the retry receives a response.
    if (keys.length === 1) return;

    await route.fulfill({ json: fixture });
  });

  await harness.gotoHome();
  await page.getByRole("link", { name: "Import from Tricount" }).click();
  const key = page.getByLabel("Tricount URL or key");
  await key.fill("trip123");
  await key.press("Enter");
  await expect(page.getByText("Fetching expenses and participants…")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/migrate\/tricount/);
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("alert")).toContainText("Couldn’t open this link");
  await expect(key).toHaveValue("trip123");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Import party" }).click();
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeFocused();
  await expect(activeScreen(page).getByText(fixture.party.name, { exact: true })).toBeVisible();
  expect(keys).toEqual(["trip123", "trip123"]);
  await page.getByRole("button", { name: "View party" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Who are you?" })).toBeVisible();
  await harness.selectParticipantIdentity("Alex");
  await expect(page.getByText("Cabin groceries")).toBeVisible();
});

test("checks namesakes before saving an imported identity", async ({ harness, page }) => {
  const fixture = createImbalancedPartyFixture();

  const data = {
    ...fixture,
    party: {
      ...fixture.party,
      participants: {
        ...fixture.party.participants,
        "participant-blair": { id: "participant-blair", name: "Alex (2)", importedAlias: "Alex" },
        "participant-casey": { id: "participant-casey", name: "Casey", isArchived: true },
      },
    },
    photos: [{ id: "receipt", url: "https://fixture.invalid/receipt" }],
  };

  await page.route("**/api/migrate?*", (route) => route.fulfill({ json: data }));
  await harness.goto("/migrate/tricount");
  const field = page.getByLabel("Tricount URL or key");
  await field.fill("trip123");
  const sheet = await page.getByRole("dialog", { name: "Import from Tricount" }).elementHandle();
  await field.press("Enter");
  const review = page.getByRole("dialog", { name: "Review import" });
  await expect(review).toBeVisible();
  expect(await review.evaluate((node, initial) => node === initial, sheet)).toBe(true);
  await review.getByText("Import attachments", { exact: false }).click();
  await page.goBack();
  await expect(review).toBeHidden();
  await expect(field).toHaveValue("trip123");
  await field.press("Enter");
  await expect(review.getByRole("checkbox")).not.toBeChecked();
  await review.getByRole("button", { name: "Import party" }).click();
  await page.getByText("Alex (2)", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Casey" })).toHaveCount(0);
  const view = page.getByRole("button", { name: "Join as Alex (2)" });
  await view.click();
  const confirm = page.getByRole("dialog", { name: "Join as Alex (2)?" });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(Object.values((await harness.readPartyList()).participantInParties)).toEqual([]);
  await view.click();
  await confirm.getByRole("button", { name: "This is me" }).click();
  await expect(page.getByText("Cabin groceries")).toBeVisible();
  expect(Object.values((await harness.readPartyList()).participantInParties)).toEqual([
    "participant-blair",
  ]);
});

test.describe("compact Spanish import", () => {
  test.use({
    viewport: { width: 320, height: 480 },
    locale: "es-ES",
    hasTouch: true,
    reducedMotion: "reduce",
  });
  test("returns home from direct entry and opens a fresh form on the next visit", async ({
    harness,
    page,
  }) => {
    await harness.goto("/migrate/tricount");
    await page.addStyleTag({
      content: ":root { --safe-area-inset-top: 40px; --safe-area-inset-bottom: 32px; }",
    });
    const field = page.getByRole("textbox");
    await field.fill("https://tricount.com/");
    const submit = page.getByRole("button", { name: "Vista previa del grupo", exact: true });
    await expect(submit).toBeDisabled();
    await expect(submit).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { name: "Importar desde Tricount" })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar", exact: true }).tap();
    await page.getByRole("link", { name: "Importar desde Tricount" }).tap();
    await expect(field).toHaveValue("");
    await expect(submit).toBeDisabled();
  });
});

test("keeps an imported party on home when the user leaves before opening it", async ({
  harness,
  page,
}) => {
  await page.route("**/api/migrate?*", (route) =>
    route.fulfill({
      json: {
        party: {
          type: "party",
          name: "Imported trip",
          description: "",
          currency: "EUR",
          participants: {
            alice: { id: "alice", name: "Alice" },
            bob: { id: "bob", name: "Bob" },
          },
        },
        expenses: [
          {
            name: "Lunch",
            paidAt: "2026-01-01T00:00:00.000Z",
            paidBy: { alice: 1000 },
            shares: { alice: { type: "divide", value: 1 }, bob: { type: "divide", value: 1 } },
            photos: [],
          },
        ],
        photos: [],
      },
    }),
  );
  await harness.goto("/migrate/tricount");
  await page.getByLabel("Tricount URL or key").fill("https://tricount.com/abc123");
  await page.getByRole("button", { name: "Preview party" }).click();
  await page.getByRole("button", { name: "Import party" }).click();
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();

  await harness.goto("/");
  await page.getByRole("link", { name: /Imported trip/ }).click();
  await expect(page).toHaveURL(/\/party\/[^/]+\/who/);
  await expect(page.getByText("Alice", { exact: true })).toBeVisible();
});
