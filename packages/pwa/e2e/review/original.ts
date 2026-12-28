import { expect } from "@playwright/test";
import { createSettlementPartyFixture } from "../harness/scenarios";
import { activeMenu } from "../harness/activeScreen";
import type { CaptureContext } from "./capture.spec";
import type { ReviewScreenId } from "./screens";

// Before the redesign the account actions were in the header, and the settings
// editors shared one scrolling form. Capture the matching controls in place.
function settings(label: string) {
  return async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings");
    await page.getByText(label, { exact: true }).first().scrollIntoViewIfNeeded();
  };
}

// The original import started immediately, without a review step.
function originalImport(loading: boolean) {
  return async ({ page, harness }: CaptureContext) => {
    await page.route("**/api/migrate?*", (route) => {
      if (loading) return;

      return route.fulfill({ json: { ...createSettlementPartyFixture(), photos: [] } });
    });
    await harness.goto("/migrate/tricount");
    await page.getByLabel("Tricount URL or key").fill("trip123");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByText(loading ? "Migration in progress" : "Migration successful"),
    ).toBeVisible();
  };
}

export const original: Partial<Record<ReviewScreenId, (context: CaptureContext) => Promise<void>>> =
  {
    "home-profile": async ({ page, harness }) => {
      await harness.gotoHome();
      await page.getByRole("button", { name: "Profile and app menu" }).click();
      await expect(activeMenu(page)).toBeVisible();
    },
    "profile-edit": settings("Username"),
    "profile-accent": settings("Accent color"),
    "profile-privacy": settings("Privacy"),
    "payment-methods": settings("Get paid"),
    "payment-picker": async ({ page, harness }) => {
      await harness.goto("/settings");
      await page.getByRole("button", { name: /Add payment method/ }).click();
      await expect(page.getByText("Venmo", { exact: true })).toBeVisible();
    },
    "import-complete": originalImport(false),
    "import-loading": originalImport(true),
    "import-validation": async ({ page, harness }) => {
      await harness.goto("/migrate/tricount");
      await page.getByLabel("Tricount URL or key").fill("not an invite");
      await expect(page.getByText(/Please paste the Tricount/)).toBeVisible();
    },
    "import-error": async ({ page, harness }) => {
      await page.route("**/api/migrate?*", (route) =>
        route.fulfill({ status: 500, json: { error: "Unavailable", data: {} } }),
      );
      await harness.goto("/migrate/tricount");
      await page.getByLabel("Tricount URL or key").fill("trip123");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Couldn't import this tricount" }),
      ).toBeVisible();
    },
  };
