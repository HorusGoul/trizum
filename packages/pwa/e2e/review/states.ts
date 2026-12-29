import { expect, type Page } from "@playwright/test";
import { activeDialog, activeMenu, activeScreen } from "../harness/activeScreen";
import { enterCalculatorValue } from "../harness/calculator";
import { stableScreenshot } from "../harness/stableScreenshot";
import {
  createDebtTransferDestinationFixture,
  createSettlementPartyFixture,
  defaultParticipants,
  debtTransferJourney,
} from "../harness/scenarios";
import { ExpenseDetailPage } from "../pages/expense-detail.page";
import { HomePage } from "../pages/home.page";
import { PartyPage } from "../pages/party.page";
import { TransferDebtPage } from "../pages/transfer-debt.page";
import type { CaptureContext } from "./capture.spec";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });

function introduction(step: number) {
  return async ({ page, harness }: CaptureContext) => {
    // SVG images have their own animation timeline, outside document.getAnimations().
    await page.route("**/neighborhood*.svg", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replaceAll(
          "prefers-reduced-motion:no-preference",
          "prefers-reduced-motion:disabled",
        ),
      });
    });
    await harness.goto("/onboarding");
    await expect(button(page, "Eating out")).toBeVisible();

    if (!step) return;
    await button(page, "Eating out").click();
    await expect(button(page, "Continue")).toBeVisible();

    for (let i = 1; i < step && i < 3; i++) await button(page, "Continue").click();

    if (step === 3) await expect(button(page, "My treat")).toBeVisible();

    if (step === 4) {
      await button(page, "My treat").click();
      await button(page, "See who owes what").click();
      await expect(page.getByRole("heading", { name: "Ava owes you €20" })).toBeVisible();
    }
  };
}

function profile(name: RegExp) {
  return async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings");
    await button(page, name).click();
    await expect(activeDialog(page)).toBeVisible();
  };
}

function migration(state: "error" | "validation" | "review" | "loading" | "complete") {
  return async ({ page, harness }: CaptureContext) => {
    const photos =
      state === "loading" ? [{ id: "receipt", url: "https://fixture.invalid/receipt" }] : [];

    await page.route("https://fixture.invalid/receipt", () => {});
    await page.route("**/api/migrate?*", (route) =>
      route.fulfill(
        state === "error"
          ? { status: 500, json: { error: "Unavailable", data: {} } }
          : { json: { ...createSettlementPartyFixture(), photos } },
      ),
    );
    await harness.goto("/migrate/tricount");
    const field = page.getByLabel("Tricount URL or key");

    if (state === "validation") {
      await field.fill("not an invite");
      await expect(page.getByText(/Paste a valid Tricount/)).toBeVisible();

      return;
    }

    await field.fill("trip123");
    await field.press("Enter");

    if (state === "error") {
      await expect(page.getByRole("alert")).toBeVisible();

      return;
    }

    await expect(activeDialog(page, "Review import")).toBeVisible();

    if (state === "review") return;
    await button(page, "Import party").click();
    await expect(
      page.getByRole("heading", {
        name: state === "loading" ? "Importing from Tricount" : "Import complete",
      }),
    ).toBeVisible();
  };
}

async function offline(page: Page) {
  // Going offline before the first paint can strand fonts and the icon sprite.
  await stableScreenshot(page, "viewport");
  await page.context().setOffline(true);
  await expect(page.getByRole("status").filter({ hasText: /Offline/ })).toBeVisible();
}

function partyAction(name: RegExp) {
  return async ({ page, openParty }: CaptureContext) => {
    await openParty();
    await button(page, "Menu").click();
    await activeMenu(page).getByRole("menuitem", { name }).click();
    await expect(activeMenu(page)).toBeHidden();
  };
}

function wrapped(slide: number) {
  return async ({ page, harness, partyPath }: CaptureContext) => {
    await page.route("**/api/flags", (route) =>
      route.fulfill({ json: { userId: null, flags: { wrapped2026: { value: true } } } }),
    );
    await harness.goto(partyPath + "/wrapped/2026?paused=true&slide=" + slide);
    await expect(button(page, "Play")).toBeVisible();
  };
}

function transfer(step: "participant" | "confirm" | "success" | "expired") {
  return async ({ page, harness }: CaptureContext) => {
    const [origin, destination] = await harness.seedParties([
      createSettlementPartyFixture(),
      createDebtTransferDestinationFixture(),
    ]);

    await harness.seedPartyList({
      username: "Alex Rivera",
      locale: "en",
      hue: 250,
      parties: { [origin.partyId]: true, [destination.partyId]: true },
      participantInParties: {
        [origin.partyId]: debtTransferJourney.originMemberParticipantId,
        [destination.partyId]: debtTransferJourney.destinationMemberParticipant.id,
      },
    });

    if (step === "expired") {
      await harness.goto(
        `/party/${origin.partyId}/transfer-debt?fromId=${defaultParticipants.blair.id}&toId=removed-participant&amount=2999`,
      );
      await expect(page.getByText("This debt is no longer available")).toBeVisible();

      return;
    }

    await harness.gotoParty(origin.partyId, "balances");
    await new PartyPage(page).transferDebtButton.click();
    const flow = new TransferDebtPage(page);
    await expect(
      page.getByRole("region", { name: /Who will you owe in|Choose who receives it/ }),
    ).toBeVisible();

    if (step === "participant") return;
    await button(page, /Alex Smith/).click();
    await expect(flow.confirmationStep).toBeVisible();

    if (step === "confirm") return;
    await flow.confirmTransferButton.click();
    await expect(
      page.getByRole("heading", { name: "Debt transfer to another party" }),
    ).toBeVisible();
  };
}

async function templates({ page, harness, partyPath }: CaptureContext) {
  await harness.navigate(partyPath + "/settings/expense-templates");
  await page.getByRole("link", { name: "Add", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Groceries");
  await button(page, "Save").click();
  await expect(page.getByText("Expense template created").last()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Expense templates", exact: true })).toBeVisible();
  await harness.navigate(partyPath);
  await expect(page.getByText("Expense template created")).toBeHidden();
  await new PartyPage(page).addExpenseFab.click();
  await expect(activeDialog(page, "Add an expense")).toBeVisible();
}

async function receipt({ page, harness, partyPath }: CaptureContext) {
  await harness.goto(partyPath + "/add");

  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 460;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 360, 460);
    ctx.fillStyle = "#222";
    ctx.font = "20px monospace";
    [
      "LAKE MARKET",
      "14 Feb 2026",
      "-----------------------",
      "Fruit             12.00",
      "Bread              6.00",
      "-----------------------",
      "TOTAL          EUR 18.00",
    ].forEach((line, i) => ctx.fillText(line, 30, 60 + i * 50));

    return canvas.toDataURL().split(",")[1];
  });

  await page.getByLabel("Upload photo", { exact: true }).setInputFiles({
    name: "receipt.png",
    mimeType: "image/png",
    buffer: Buffer.from(image, "base64"),
  });
  await button(page, "View photo").scrollIntoViewIfNeeded();
}

export const captureStates = {
  onboarding: introduction(0),
  "onboarding-dinner": introduction(1),
  "onboarding-split": introduction(2),
  "onboarding-treat": introduction(3),
  "onboarding-result": introduction(4),
  "onboarding-replay": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings");
    await page.getByRole("link", { name: "Replay onboarding" }).click();
    await button(page, "Big groups").click();
    await expect(page.getByRole("heading", { name: "A weekend for 24" })).toBeVisible();
  },
  "home-profile": async ({ page, harness }: CaptureContext) => {
    await harness.gotoHome();
    await page.getByRole("tab", { name: "Profile" }).click();
    await expect(button(page, /Edit profile/)).toBeVisible();
  },
  "home-offline": async ({ page, harness }: CaptureContext) => {
    await harness.gotoHome();
    await new HomePage(page).expectPartyVisible("Weekend trip");
    await offline(page);
  },
  "join-filled": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/join");
    await page.getByLabel("Link or code").fill("weekend");
  },
  "join-scanner": async ({ page, harness }: CaptureContext) => {
    // Keep the scanner open without requesting a camera or racing the error toast.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        value: { getUserMedia: () => new Promise<MediaStream>(() => {}) },
      });
    });
    await harness.goto("/join");
    await button(page, /^Scan QR code/).click();
    await expect(page.getByRole("heading", { name: "Scan QR code" })).toBeVisible();
  },
  "import-validation": migration("validation"),
  "import-error": migration("error"),
  "import-review": migration("review"),
  "import-loading": migration("loading"),
  "import-complete": migration("complete"),
  "profile-edit": profile(/Edit profile/),
  "profile-accent": profile(/Accent color/),
  "profile-privacy": profile(/^Privacy/),
  "profile-appearance": profile(/Appearance/),
  "profile-language": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings");
    await button(page, /Language/).click();
    await expect(page.getByRole("listbox")).toBeVisible();
  },
  "auth-password": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings/cloud-sync");
    await button(page, "Sign in with password").click();
    await expect(button(page, "Forgot password?")).toBeVisible();
  },
  "auth-forgot": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings/cloud-sync");
    await button(page, "Sign in with password").click();
    await button(page, "Forgot password?").click();
    await expect(button(page, "Send password link")).toBeVisible();
  },
  "payment-methods": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings/payment-methods");
    await expect(button(page, "Venmo")).toBeVisible();
  },
  "payment-picker": async ({ page, harness }: CaptureContext) => {
    await harness.goto("/settings/payment-methods");
    await button(page, "Venmo").click();
    await page.getByRole("textbox", { name: "Venmo", exact: true }).fill("@alex");
    await button(page, "Add a way to get paid").click();
    await expect(activeDialog(page)).toBeVisible();
  },
  premium: async ({ page, harness }: CaptureContext) => {
    await harness.goto("/redeem");
    await page.getByText("How do I redeem my code?", { exact: true }).click();
    await button(page, "Premium settings").click();
    await expect(activeDialog(page, "trizum Premium")).toBeVisible();
  },
  "party-empty": async ({ page, openParty }: CaptureContext) => {
    await openParty();
    await expect(page.getByRole("tabpanel", { name: "Expenses" })).toBeVisible();
  },
  "balances-empty": async ({ page, openParty }: CaptureContext) => {
    await openParty("balances");
    await expect(page.getByText(/Everyone’s settled|Nobody owes you money/)).toBeVisible();
  },
  "balances-sort": async ({ page, openParty }: CaptureContext) => {
    await openParty("balances");
    await button(page, "Sort balances").click();
    await expect(
      activeDialog(page, "Sort balances").getByRole("option").first().or(activeMenu(page)),
    ).toBeVisible();
  },
  "party-personal": partyAction(/Personal mode/),
  "party-leave": async (context: CaptureContext) => {
    await partyAction(/Leave party/)(context);
    await expect(activeDialog(context.page, /Leave/)).toBeVisible();
  },
  "party-offline": async ({ page, openParty }: CaptureContext) => {
    await openParty();
    await offline(page);
  },
  "stats-filter": async ({ page, harness, partyPath }: CaptureContext) => {
    await harness.goto(partyPath + "/stats");
    await button(page, /Timeframe/).click();
    await expect(page.getByRole("listbox")).toBeVisible();
  },
  "stats-empty": async ({ page, harness, partyPath }: CaptureContext) => {
    await harness.goto(partyPath + "/stats");
    await expect(activeScreen(page).getByRole("heading", { name: "Party stats" })).toBeVisible();
  },
  timeline: async ({ page, harness, partyPath }: CaptureContext) => {
    await harness.goto(partyPath + "/timeline");
    await expect(
      activeScreen(page).getByRole("heading", { name: "Timeline", exact: true }),
    ).toBeVisible();
  },
  "timeline-edits": async ({ page, harness, partyPath }: CaptureContext) => {
    await harness.goto(partyPath);
    await new PartyPage(page).openExpenseInLog("Cabin groceries");

    if (process.env.REVIEW_ORIGINAL === "true") {
      await button(page, "Menu").click();
      await activeMenu(page).getByRole("menuitem", { name: "Edit" }).click();
    } else await new ExpenseDetailPage(page).openEdit();
    await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "165");
    await button(page, "Save").click();
    await expect(button(page, /Edited .* by Blair/)).toBeVisible();
    await harness.navigate(partyPath + "/timeline");
    await button(page, "Edits").click();
    await expect(button(page, /Blair edited Cabin groceries/)).toBeVisible();
  },
  wrapped: wrapped(0),
  "wrapped-totals": wrapped(1),
  "transfer-participant": transfer("participant"),
  "transfer-confirm": transfer("confirm"),
  "transfer-success": transfer("success"),
  "transfer-expired": transfer("expired"),
  "expense-missing": async ({ page, harness, partyPath }: CaptureContext) => {
    await harness.goto(partyPath + "/expense/missing");
    await expect(page.getByRole("heading", { name: "Expense not found" })).toBeVisible();
  },
  "expense-checks": async ({ page, harness, partyPath }: CaptureContext) => {
    await harness.goto(partyPath + "/add");
    await page.getByLabel("Title", { exact: true }).fill("Lunch");
    await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "25");
    await button(page, "Save").click();
    await expect(activeDialog(page, "Expense checks")).toBeVisible();
  },
  "expense-receipt": receipt,
  "expense-gallery": async (context: CaptureContext) => {
    await receipt(context);
    await button(context.page, "View photo").click();
    await expect(button(context.page, "Close")).toBeVisible();
  },
  "template-picker": templates,
  "template-options": async (context: CaptureContext) => {
    await templates(context);
    await button(context.page, "Expense template options").click();
    await expect(activeMenu(context.page)).toBeVisible();
  },
};
