/// <reference types="node" />

import { mkdir, rm, writeFile } from "node:fs/promises";
import {
  activeDialog,
  activeMenu,
  activeOverlay,
  activeScreen,
  activeToast,
  waitForNavigationComplete,
} from "../harness/activeScreen";
import { stableScreenshot } from "../harness/stableScreenshot";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  createPaymentPartyFixture,
  createPartyFixture,
  createSettlementPartyFixture,
  defaultParticipants,
} from "../harness/scenarios";
import { test, type BrowserHarness } from "../harness/trizum.fixture";
import { captureStates } from "./states";
import { original } from "./original";
import { openLicenses } from "./licenses";
import { HomePage } from "../pages/home.page";
import { PartyPage } from "../pages/party.page";
import { PayPage } from "../pages/pay.page";
import { TransferDebtPage } from "../pages/transfer-debt.page";
import { ExpenseDetailPage } from "../pages/expense-detail.page";
import { inspectActiveScreenQa } from "../visual/qaGuardrails";
import {
  maxScrollShots,
  reviewModes,
  reviewScreens,
  reviewShotFileName,
  type ReviewScreenId,
} from "./screens";

const outputDir = path.resolve(process.env.VISUAL_REVIEW_DIR ?? "visual-review");
const { alex, blair, casey } = defaultParticipants;
const settlementSearch = `fromId=${blair.id}&toId=${alex.id}&amount=3000`;

export interface CaptureContext {
  page: Page;
  harness: BrowserHarness;
  /** Base path of the seeded party, such as `/party/<id>`. */
  partyPath: string;
  openParty: (tab?: "expenses" | "balances") => Promise<void>;
}

function createReviewPartyFixture() {
  const everyone = [alex.id, blair.id, casey.id];

  const expense = (
    name: string,
    day: number,
    paidBy: string,
    cents: number,
    sharedBy: string[],
  ) => ({
    name,
    paidAt: `2026-02-${String(day).padStart(2, "0")}T18:30:00.000Z`,
    paidBy: { [paidBy]: cents },
    shares: Object.fromEntries(sharedBy.map((id) => [id, { type: "divide" as const, value: 1 }])),
    photos: [],
  });

  return {
    ...createPaymentPartyFixture(),
    expenses: [
      expense("Cabin groceries", 14, alex.id, 9000, everyone),
      expense("Kayak rental", 14, casey.id, 6450, everyone),
      expense("Gas", 13, alex.id, 5210, everyone),
      expense("Breakfast churros", 13, blair.id, 1890, [blair.id, casey.id]),
      expense("Lake house deposit", 12, alex.id, 24000, everyone),
      expense("Firewood", 12, casey.id, 1500, everyone),
    ],
  };
}

async function openEntrySheet({ page, harness }: CaptureContext, path: string, title: string) {
  await harness.goto(path);
  await waitForNavigationComplete(page, path, { ready: activeDialog(page, title) });
}

async function openRoute({ page, harness }: CaptureContext, path: string, heading: string) {
  await harness.goto(path);
  await waitForNavigationComplete(page, path, {
    ready: activeScreen(page).getByRole("heading", { name: heading, exact: true }),
  });
}

async function openPartyMenu({ page, openParty }: CaptureContext) {
  await openParty();
  await activeScreen(page).getByRole("button", { name: "Menu", exact: true }).click();
  await expect(activeMenu(page)).toBeVisible();
}

async function openPromoCode({ page, harness }: CaptureContext, code = "") {
  await harness.goto(code ? `/redeem?code=${code}` : "/redeem");
  const field = activeScreen(page).getByRole("textbox", { name: "Promo code" });
  await expect(field).toBeVisible();
  await expect(field).toHaveValue(code);
}

async function openExpenseDetail({ page, openParty }: CaptureContext) {
  await openParty();
  await new PartyPage(page).openExpenseInLog("Cabin groceries");
}

async function openExpenseForm({ page, harness, partyPath }: CaptureContext) {
  await harness.goto(`${partyPath}/add`);
  await expect(activeScreen(page).getByRole("heading", { name: "New expense" })).toBeVisible();
}

const captures: Record<ReviewScreenId, (context: CaptureContext) => Promise<void>> = {
  ...captureStates,
  "home-empty": async ({ page, harness }) => {
    await harness.gotoHome();
    await expect(new HomePage(page).welcomeHeading).toBeVisible();
  },
  home: async ({ page, harness }) => {
    await harness.gotoHome();
    await new HomePage(page).expectPartyVisible("Weekend trip");
  },
  "home-menu": async ({ page, harness }) => {
    await harness.gotoHome();
    await activeScreen(page).getByRole("button", { name: "Add or create" }).click();
    await expect(activeMenu(page)).toBeVisible();
  },
  "new-party": (context) => openRoute(context, "/new", "Create a Party"),
  join: (context) => openEntrySheet(context, "/join", "Join a party"),
  settings: (context) => openRoute(context, "/settings", "Profile"),
  "settings-saved-toast": async ({ page, harness }) => {
    await harness.goto("/settings");
    await activeScreen(page)
      .getByRole("button", { name: /Edit profile/ })
      .click();
    await activeDialog(page).getByLabel("Username").fill("Alex R.");
    await activeDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(activeDialog(page)).toBeHidden();
    await expect(activeToast(page, "Settings saved")).toBeVisible();
  },
  "cloud-sync": async ({ page, harness }) => {
    await harness.goto("/settings/cloud-sync");
    await expect(activeDialog(page, "Sign in")).toBeVisible();
  },
  archived: (context) => openRoute(context, "/archived", "No archived parties"),
  about: (context) => openRoute(context, "/about", "About"),
  "third-party-licenses": ({ page, harness }) => openLicenses(page, harness),
  support: (context) => openRoute(context, "/support", "Support"),
  "privacy-policy": (context) => openRoute(context, "/privacy-policy", "Privacy Policy"),
  terms: (context) => openRoute(context, "/terms", "Terms of Service"),
  "migrate-tricount": (context) =>
    openEntrySheet(context, "/migrate/tricount", "Import from Tricount"),
  redeem: (context) => openPromoCode(context),
  "redeem-code": (context) => openPromoCode(context, "TRIZUM-TEST"),
  "reset-password": async ({ page, harness }) => {
    await harness.goto("/reset-password?token=review");
    await expect(activeScreen(page).getByLabel("New password", { exact: true })).toBeVisible();
  },
  "reset-password-invalid": async ({ page, harness }) => {
    await harness.goto("/reset-password");
    await expect(
      activeScreen(page).getByText("Password reset link is invalid or expired."),
    ).toBeVisible();
  },
  expenses: async ({ page, openParty }) => {
    await openParty();
    await expect(activeScreen(page).getByText("Cabin groceries")).toBeVisible();
  },
  "party-menu": openPartyMenu,
  balances: async ({ page, openParty }) => {
    await openParty("balances");
    await expect(new PartyPage(page).balanceGuidanceHeading).toBeVisible();
  },
  stats: (context) => openRoute(context, `${context.partyPath}/stats`, "Party stats"),
  pay: async ({ page, openParty }) => {
    await openParty("balances");
    await activeScreen(page).getByRole("button", { name: /^Pay / }).click();
    await new PayPage(page).expectLoaded("Pay");
  },
  "transfer-debt": async ({ page, harness, partyPath }) => {
    await harness.goto(`${partyPath}/transfer-debt?${settlementSearch}`);
    await new TransferDebtPage(page).expectLoaded();
  },
  "party-settings": (context) =>
    openRoute(context, `${context.partyPath}/settings`, "Party Settings"),
  "party-settings-details": (context) =>
    openRoute(context, `${context.partyPath}/settings/details`, "Party details"),
  "party-settings-participants": (context) =>
    openRoute(context, `${context.partyPath}/settings/participants`, "Participants"),
  "party-settings-templates": (context) =>
    openRoute(context, `${context.partyPath}/settings/expense-templates`, "Expense templates"),
  "template-editor": (context) =>
    openRoute(context, `${context.partyPath}/settings/expense-templates/new`, "New template"),
  share: async (context) => {
    const { page } = context;
    await openPartyMenu(context);
    await activeMenu(page).getByRole("menuitem", { name: "Share party" }).click();
    const sheet = activeDialog(page, "Share party");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("figure", { name: "Invite QR code" })).toBeInViewport();
  },
  who: (context) => openRoute(context, `${context.partyPath}/who`, "Who are you?"),
  "party-continue": (context) =>
    openRoute(context, `${context.partyPath}/continue`, "Your party is ready"),
  "expense-detail": openExpenseDetail,
  "expense-detail-menu": async (context) => {
    await openExpenseDetail(context);
    await activeScreen(context.page).getByRole("button", { name: "Menu", exact: true }).click();
    await expect(activeMenu(context.page)).toBeVisible();
  },
  "expense-delete-dialog": async (context) => {
    await openExpenseDetail(context);
    await new ExpenseDetailPage(context.page).openDeleteConfirmation();
    await expect(context.page.getByRole("dialog", { name: "Menu", exact: true })).toBeHidden();
  },
  "expense-form": openExpenseForm,
  "expense-form-filled": async (context) => {
    await openExpenseForm(context);
    await activeScreen(context.page).getByLabel("Title").fill("Pizza night");
    await activeScreen(context.page).getByText("Include all").click();
  },
  "expense-form-validation": async (context) => {
    await openExpenseForm(context);
    await activeScreen(context.page).getByRole("button", { name: "Save" }).click();
    await expect(activeScreen(context.page).getByText("Title is required")).toBeVisible();
  },
  "expense-form-calculator": async (context) => {
    await openExpenseForm(context);
    await activeScreen(context.page).getByLabel("Amount", { exact: true }).click();
    await expect(activeOverlay(context.page, "application", "Calculator")).toBeVisible();
  },
  "expense-form-select": async (context) => {
    await openExpenseForm(context);
    await activeScreen(context.page)
      .getByRole("button", { name: /Currency/ })
      .click();
    await expect(activeOverlay(context.page, "listbox")).toBeVisible();
  },
  "expense-form-date-picker": async (context) => {
    await openExpenseForm(context);
    await activeScreen(context.page).getByRole("button", { name: "Calendar" }).click();
    await expect(activeDialog(context.page)).toBeVisible();
  },
  "expense-edit": async (context) => {
    await openExpenseDetail(context);
    await new ExpenseDetailPage(context.page).openEdit();
  },
};

/** Scroll the page's tallest scroller by most of a screen; report whether it moved. */
async function scrollMainScroller(page: Page) {
  return page.evaluate(() => {
    const scrollers = [document.scrollingElement, ...document.querySelectorAll("*")].filter(
      (element): element is Element =>
        element !== null &&
        !element.closest("[inert]") &&
        element.checkVisibility({ visibilityProperty: true }) &&
        element.clientHeight > 300 &&
        element.scrollHeight - element.clientHeight > 40 &&
        (element === document.scrollingElement ||
          ["auto", "scroll"].includes(getComputedStyle(element).overflowY)),
    );

    const overflow = (element: Element) => element.scrollHeight - element.clientHeight;

    const target = scrollers.reduce<Element | null>(
      (tallest, element) =>
        tallest === null || overflow(element) > overflow(tallest) ? element : tallest,
      null,
    );

    if (!target) return false;

    const before = target.scrollTop;
    target.scrollTop = before + target.clientHeight * 0.85;

    return target.scrollTop - before > 20;
  });
}

for (const mode of reviewModes) {
  test.describe(mode, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
      await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
      await page.clock.setFixedTime(new Date("2026-02-15T12:00:00Z"));
    });

    for (const screen of reviewScreens) {
      test(screen.id, async ({ page, harness }) => {
        test.skip(
          process.env.REVIEW_ORIGINAL === "true" && screen.id === "profile-appearance",
          "The original app had no Appearance picker.",
        );
        await harness.seedPartyList({
          username: "Alex Rivera",
          phone: "",
          locale: "en",
          hue: 250,
        });

        let partyPath = "";
        let openParty: CaptureContext["openParty"] = async () => {};

        if (
          screen.id !== "home-empty" &&
          !screen.id.startsWith("onboarding") &&
          (!screen.id.startsWith("transfer-") || screen.id === "transfer-debt")
        ) {
          const fixture =
            screen.id === "party-empty" ||
            screen.id === "balances-empty" ||
            screen.id === "stats-empty"
              ? createPartyFixture()
              : screen.id === "transfer-debt"
                ? createSettlementPartyFixture()
                : createReviewPartyFixture();

          const party =
            screen.id === "who"
              ? await harness.seedJoinableParty(fixture)
              : await harness.seedJoinedParty({ fixture, memberParticipantId: blair.id });

          partyPath = `/party/${party.partyId}`;
          openParty = (tab) => harness.gotoParty(party.partyId, tab);
        }

        const legacy = process.env.REVIEW_ORIGINAL === "true" ? original[screen.id] : undefined;
        const capture = legacy ?? captures[screen.id];
        await capture({ page, harness, partyPath, openParty });

        // Older reference builds always start dark and have no Appearance setting.
        if (process.env.REVIEW_ORIGINAL === "true" && mode === "light") {
          await page.evaluate(() => document.documentElement.classList.remove("dark"));
        }

        const shots = "scroll" in screen ? maxScrollShots : 1;

        let captured = 0;

        for (let shot = 1; shot <= shots; shot++) {
          if (shot > 1 && !(await scrollMainScroller(page))) break;

          const image = await stableScreenshot(page, "viewport");
          await mkdir(path.join(outputDir, mode), { recursive: true });
          const output = path.join(outputDir, mode, reviewShotFileName(screen.id, shot));
          const report = await inspectActiveScreenQa(page, screen.id);
          await writeFile(output + ".json", JSON.stringify(report, null, 2) + "\n");
          await writeFile(output, image);
          captured = shot;
        }

        // A page that got shorter must not keep its old scrolled screenshots.
        for (let shot = captured + 1; shot <= maxScrollShots; shot++) {
          const output = path.join(outputDir, mode, reviewShotFileName(screen.id, shot));
          await rm(output, { force: true });
          await rm(output + ".json", { force: true });
        }
      });
    }
  });
}
