import { expect, test } from "./harness/trizum.fixture";
import { JoinTrizumPage } from "./pages/join-trizum.page";

test.describe("Join trizum form", () => {
  test("keeps the entered invite when validation fails", async ({ harness, page }) => {
    const joinPage = new JoinTrizumPage(page);
    const invalidInvite = "not-a-party-code";

    await harness.goto("/join");
    await joinPage.expectLoaded();
    await joinPage.codeField.fill(invalidInvite);
    await joinPage.codeField.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());

    await expect(page).toHaveURL(/\/join(?:\?.*)?$/);
    await expect(joinPage.codeField).toHaveValue(invalidInvite);
    await expect(page.getByText("Invalid trizum party code")).toBeVisible();
  });
});

test("dismisses the Join sheet and opens with a fresh draft", async ({ harness, page }) => {
  await harness.gotoHome();
  const join = page.getByRole("link", { name: "Join a party" });
  await join.click();
  const sheet = page.getByRole("dialog", { name: "Join a party" });
  await sheet.getByLabel("Link or code").fill("draft");
  await page.goBack();
  await expect(join).toBeVisible();
  await join.click();
  await expect(sheet.getByLabel("Link or code")).toHaveValue("");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(join).toBeVisible();
});

test("Back from the full-screen scanner restores the direct-entry sheet and draft", async ({
  harness,
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => new Promise<MediaStream>(() => {}) },
    });
  });
  await harness.goto("/join");
  const join = new JoinTrizumPage(page);
  await join.expectLoaded();
  await join.codeField.fill("my draft");
  await page.getByRole("button", { name: "Scan QR code" }).click();
  await expect(page.getByRole("heading", { name: "Scan QR code" })).toBeVisible();
  await page.goBack();
  await join.expectLoaded();
  await expect(join.codeField).toHaveValue("my draft");
  await page.goBack();
  await expect(page.getByRole("link", { name: "Join a party" })).toBeVisible();
});
