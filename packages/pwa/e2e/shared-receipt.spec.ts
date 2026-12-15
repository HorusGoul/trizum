import type { Page } from "@playwright/test";
import { expect, test } from "./harness/trizum.fixture";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { enterCalculatorValue } from "./harness/calculator";
import { ExpenseDetailPage } from "./pages/expense-detail.page";

test.use({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });

test.skip(({ browserName }) => browserName !== "chromium", "Web Share Target requires Chromium.");

async function sharePhoto(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    context.fillText("Coffee 25", 10, 40);

    const image = await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob!), "image/png"),
    );

    const form = document.createElement("form");
    form.method = "post";
    form.enctype = "multipart/form-data";
    form.action = "/share-receipt";
    const transfer = new DataTransfer();
    transfer.items.add(new File([image], "ticket.png", { type: image.type }));
    const file = document.createElement("input");
    file.type = "file";
    file.name = "photo";
    file.files = transfer.files;
    form.append(file);
    document.body.append(form);
    form.submit();
  });
  await expect(page.getByRole("heading", { name: "Choose a party" })).toBeVisible();
}

test("shares a single photo into a chosen party and saves it with the expense", async ({
  harness,
  page,
}) => {
  const fixture = createPartyFixture();

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.gotoHome();
  await sharePhoto(page);
  await expect(page.getByRole("img", { name: "Shared photo" })).toBeVisible();
  await page.getByLabel("Search parties").fill("Nonsense");
  await expect(page.getByText("No matching parties")).toBeVisible();
  await page.getByLabel("Search parties").fill("Alex");
  await page.getByRole("button", { name: new RegExp(fixture.party.name) }).click();
  await expect(page).toHaveURL(new RegExp(`/party/${partyId}/add`));
  await expect(page.getByRole("button", { name: "View photo" })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Coffee");
  await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "25");
  await page.getByRole("checkbox", { name: "Include all", exact: true }).press("Space");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const detail = new ExpenseDetailPage(page);
  await expect(detail.heading("Coffee")).toBeVisible();
  await page.reload();
  await detail.openEdit();
  await expect(page.getByRole("button", { name: "View photo" })).toBeVisible();
});

test("discards an unfinished share when leaving the editor", async ({ harness, page }) => {
  const fixture = createPartyFixture();
  await harness.seedJoinedParty({ fixture, memberParticipantId: defaultParticipants.blair.id });
  await harness.gotoHome();
  await sharePhoto(page);
  await page.getByRole("button", { name: new RegExp(fixture.party.name) }).click();
  await expect(page.getByRole("button", { name: "View photo" })).toBeVisible();
  const url = page.url();
  await page.getByRole("button", { name: "Go Back" }).click();
  await expect(page).not.toHaveURL(url);
  await page.goto(url);
  await expect(page.getByText("Upload or capture an image of your receipt")).toBeVisible();
  await expect(page.getByRole("button", { name: "View photo" })).toHaveCount(0);
});

test("offers suggestions once for a signed-in member of a boosted party", async ({
  harness,
  page,
}) => {
  const user = { id: "member", name: "Alex", email: "alex@example.test" };
  await page.route("**/api/auth/get-session**", (route) =>
    route.fulfill({ json: { user, session: { userId: user.id } } }),
  );
  await page.route("**/api/premium/party-boost**", (route) => route.abort());
  let scans = 0;
  await page.route("**/api/**/receipts**", (route) => {
    scans++;

    return route.fulfill({
      json: {
        merchantName: "Cafe",
        titleSuggestions: ["Coffee"],
        total: "25.00",
        currency: "EUR",
        currencyEvidence: "TOTAL EUR",
        currencyEvidenceSource: "printed",
        items: [],
      },
    });
  });
  const fixture = createPartyFixture();

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.setPartyBoost(partyId, {
    "test-boost": {
      boostId: "test-boost",
      participantId: defaultParticipants.alex.id,
      checkedAt: new Date().toISOString(),
      boostedAt: new Date().toISOString(),
    },
  });
  await harness.gotoHome();
  await sharePhoto(page);
  expect(scans).toBe(0);
  await page.getByRole("button", { name: new RegExp(fixture.party.name) }).click();
  await page.getByText("Accept suggestions").click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Coffee");
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByRole("button", { name: "View photo" })).toHaveCount(0);
  expect(scans).toBe(1);
});
