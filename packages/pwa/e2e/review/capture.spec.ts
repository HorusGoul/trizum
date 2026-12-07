/// <reference types="node" />

import { rm } from "node:fs/promises";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { createPaymentPartyFixture, defaultParticipants } from "../harness/scenarios";
import { test, type BrowserHarness } from "../harness/trizum.fixture";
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

interface CaptureContext {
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

async function openExpenseDetail({ page, openParty }: CaptureContext) {
  await openParty();
  await page.getByRole("link").filter({ hasText: "Cabin groceries" }).click();
  await expect(page.getByRole("heading", { name: "Cabin groceries" })).toBeVisible();
}

async function openExpenseForm({ page, harness, partyPath }: CaptureContext) {
  await harness.goto(`${partyPath}/add`);
  await expect(page.getByRole("heading", { name: "New expense" })).toBeVisible();
}

const captures: Record<ReviewScreenId, (context: CaptureContext) => Promise<void>> = {
  "onboarding-story": async ({ harness }) => harness.goto("/onboarding?variant=story&clean=true"),
  "onboarding-wizard": async ({ harness }) => harness.goto("/onboarding?variant=wizard&clean=true"),
  "onboarding-sandbox": async ({ harness }) =>
    harness.goto("/onboarding?variant=sandbox&clean=true"),
  "home-empty": async ({ harness }) => harness.gotoHome(),
  home: async ({ harness }) => harness.gotoHome(),
  "home-menu": async ({ page, harness }) => {
    await harness.gotoHome();
    await page.getByRole("button", { name: "Profile and app menu" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
  },
  "new-party": async ({ harness }) => harness.goto("/new"),
  join: async ({ harness }) => harness.goto("/join"),
  settings: async ({ harness }) => harness.goto("/settings"),
  "settings-saved-toast": async ({ page, harness }) => {
    await harness.goto("/settings");
    await page.getByLabel("Username").fill("Alex R.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
  },
  "cloud-sync": async ({ page, harness }) => {
    await harness.goto("/settings/cloud-sync");
    await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
  },
  archived: async ({ harness }) => harness.goto("/archived"),
  about: async ({ harness }) => harness.goto("/about"),
  "third-party-licenses": async ({ harness }) => harness.goto("/about/third-party-licenses"),
  support: async ({ harness }) => harness.goto("/support"),
  "privacy-policy": async ({ harness }) => harness.goto("/privacy-policy"),
  terms: async ({ harness }) => harness.goto("/terms"),
  "migrate-tricount": async ({ harness }) => harness.goto("/migrate/tricount"),
  redeem: async ({ harness }) => harness.goto("/redeem"),
  "redeem-code": async ({ harness }) => harness.goto("/redeem?code=TRIZUM-TEST"),
  "reset-password": async ({ harness }) => harness.goto("/reset-password?token=review"),
  "reset-password-invalid": async ({ harness }) => harness.goto("/reset-password"),
  expenses: async ({ page, openParty }) => {
    await openParty();
    await expect(page.getByText("Cabin groceries").first()).toBeVisible();
  },
  "party-menu": async ({ page, openParty }) => {
    await openParty();
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.getByRole("menu")).toBeVisible();
  },
  balances: async ({ openParty }) => openParty("balances"),
  stats: async ({ harness, partyPath }) => harness.goto(`${partyPath}/stats`),
  pay: async ({ harness, partyPath }) => harness.goto(`${partyPath}/pay?${settlementSearch}`),
  "transfer-debt": async ({ harness, partyPath }) =>
    harness.goto(`${partyPath}/transfer-debt?${settlementSearch}`),
  "party-settings": async ({ harness, partyPath }) => harness.goto(`${partyPath}/settings`),
  "party-settings-details": async ({ harness, partyPath }) =>
    harness.goto(`${partyPath}/settings/details`),
  "party-settings-participants": async ({ harness, partyPath }) =>
    harness.goto(`${partyPath}/settings/participants`),
  "party-settings-templates": async ({ harness, partyPath }) =>
    harness.goto(`${partyPath}/settings/expense-templates`),
  "template-editor": async ({ page, harness, partyPath }) => {
    await harness.goto(`${partyPath}/settings/expense-templates/new`);
    await expect(page.getByRole("heading", { name: "New template" })).toBeVisible();
  },
  share: async ({ harness, partyPath }) => harness.goto(`${partyPath}/share`),
  who: async ({ harness, partyPath }) => harness.goto(`${partyPath}/who`),
  "party-continue": async ({ harness, partyPath }) => harness.goto(`${partyPath}/continue`),
  "expense-detail": openExpenseDetail,
  "expense-detail-menu": async (context) => {
    await openExpenseDetail(context);
    await context.page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(context.page.getByRole("menu")).toBeVisible();
  },
  "expense-delete-dialog": async (context) => {
    await openExpenseDetail(context);
    await context.page.getByRole("button", { name: "Menu", exact: true }).click();
    await context.page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(context.page.getByRole("dialog")).toBeVisible();
  },
  "expense-form": openExpenseForm,
  "expense-form-filled": async (context) => {
    await openExpenseForm(context);
    await context.page.getByLabel("Title").fill("Pizza night");
    await context.page.getByText("Include all").click();
  },
  "expense-form-validation": async (context) => {
    await openExpenseForm(context);
    await context.page.getByRole("button", { name: "Save" }).click();
    await expect(context.page.getByText("Title is required")).toBeVisible();
  },
  "expense-form-calculator": async (context) => {
    await openExpenseForm(context);
    await context.page.getByRole("button", { name: "Open calculator", exact: true }).click();
    await expect(context.page.getByRole("application", { name: "Calculator" })).toBeVisible();
  },
  "expense-form-select": async (context) => {
    await openExpenseForm(context);
    await context.page.getByRole("button", { name: /Currency/ }).click();
    await expect(context.page.getByRole("listbox")).toBeVisible();
  },
  "expense-form-date-picker": async (context) => {
    await openExpenseForm(context);
    await context.page.getByRole("button", { name: "Calendar" }).click();
    await expect(context.page.getByRole("dialog")).toBeVisible();
  },
  "expense-edit": async (context) => {
    await openExpenseDetail(context);
    await context.page.getByRole("button", { name: "Menu", exact: true }).click();
    await context.page.getByRole("menuitem", { name: "Edit" }).click();
    await context.page.waitForURL(/\/edit/);
  },
};

/** Scroll the page's tallest scroller by most of a screen; report whether it moved. */
async function scrollMainScroller(page: Page) {
  return page.evaluate(() => {
    const scrollers = [document.scrollingElement, ...document.querySelectorAll("*")].filter(
      (element): element is Element =>
        element !== null &&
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
      if (mode === "light") {
        // The app boots with a fixed dark class; drop it to exercise the light palette.
        await page.addInitScript(() => {
          const useLightPalette = () => document.documentElement?.classList.remove("dark");
          new MutationObserver(useLightPalette).observe(document, {
            childList: true,
            subtree: true,
          });
          document.addEventListener("DOMContentLoaded", useLightPalette);
        });
      }

      await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
      await page.clock.setFixedTime(new Date("2026-02-15T12:00:00Z"));
    });

    for (const screen of reviewScreens) {
      test(screen.id, async ({ page, harness }) => {
        await harness.seedPartyList({
          username: "Alex Rivera",
          phone: "",
          locale: "en",
          hue: 250,
          autoOpenCalculator: false,
        });

        let partyPath = "";
        let openParty: CaptureContext["openParty"] = async () => {};

        if (screen.id !== "home-empty") {
          const party = await harness.seedJoinedParty({
            fixture: createReviewPartyFixture(),
            memberParticipantId: blair.id,
          });

          partyPath = `/party/${party.partyId}`;
          openParty = (tab) => harness.gotoParty(party.partyId, tab);
        }

        await captures[screen.id]({ page, harness, partyPath, openParty });

        const shots = "scroll" in screen ? maxScrollShots : 1;

        let captured = 0;

        for (let shot = 1; shot <= shots; shot++) {
          if (shot > 1 && !(await scrollMainScroller(page))) break;

          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(500);
          await page.screenshot({
            path: path.join(outputDir, mode, reviewShotFileName(screen.id, shot)),
            animations: "disabled",
            caret: "hide",
          });
          captured = shot;
        }

        // A page that got shorter must not keep its old scrolled screenshots.
        for (let shot = captured + 1; shot <= maxScrollShots; shot++) {
          await rm(path.join(outputDir, mode, reviewShotFileName(screen.id, shot)), {
            force: true,
          });
        }
      });
    }
  });
}
