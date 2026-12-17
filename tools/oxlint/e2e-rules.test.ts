/// <reference types="node" />

import { describe, it } from "node:test";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { screenReadinessRule } from "./e2e/rules/screen-readiness.ts";
import { noClassSelectorsRule } from "./e2e/rules/no-class-selectors.ts";
import { noDecorativeCssAssertionsRule } from "./e2e/rules/no-decorative-css-assertions.ts";

RuleTester.describe = (name, run) => {
  void describe(name, run);
};

RuleTester.it = (name, run) => {
  void it(name, run);
};

const tester = new RuleTester();

tester.run("no-class-selectors", noClassSelectorsRule, {
  valid: [
    'page.getByRole("button", { name: "Pay" });',
    'page.getByTestId("balance-action-card");',
    'page.locator("[data-sheet-surface]");',
    "page.locator('input[aria-label=\"Upload photo. Now\"]');",
    "page.locator('a[href=\"https://trizum.app/x.png\"]');",
    'page.locator(".react-modal-sheet-container");',
    'page.locator("text=1.5 km");',
    "page.locator(dynamicSelector);",
    'page.getByText("div.rounded-xl");',
  ],
  invalid: [
    {
      code: 'page.locator("div.rounded-xl");',
      errors: [{ messageId: "classSelector" }],
    },
    {
      code: 'page.locator(".react-modal-sheet-container .bg-white");',
      errors: [{ messageId: "classSelector" }],
    },
    {
      code: 'page.locator(`[data-card="${id}"] > .shadow-surface`);',
      errors: [{ messageId: "classSelector" }],
    },
    {
      code: 'document.querySelector(".dark\\\\:bg-black");',
      errors: [{ messageId: "classSelector" }],
    },
    {
      code: 'element.closest("li.flex");',
      errors: [{ messageId: "classSelector" }],
    },
  ],
});

tester.run("no-decorative-css-assertions", noDecorativeCssAssertionsRule, {
  valid: [
    'expect(sheet).toHaveCSS("transform", "none");',
    'expect(backdrop).toHaveCSS("opacity", "1");',
    'expect(main).toHaveCSS("padding", "20px");',
    'expect(html).toHaveCSS("color-scheme", "dark");',
    'expect(html).toHaveCSS("scrollbar-gutter", "stable");',
    "expect(card).toHaveCSS(property, value);",
  ],
  invalid: [
    ...[
      "background-color",
      "border-bottom-width",
      "border-radius",
      "border-top-style",
      "box-shadow",
      "color",
      "outline-color",
    ].map((property) => ({
      code: `expect(card).toHaveCSS("${property}", value);`,
      errors: [{ messageId: "decorativeCss" }],
    })),
  ],
});

tester.run("screen-readiness", screenReadinessRule, {
  valid: [
    ...[
      'activeScreen(page).getByRole("button", { name: "Save" }).click();',
      'activeDialog(this.page, "Review").getByText("Delete");',
      'activeMenu(ctx.page).getByRole("menuitem");',
      'activeOverlay(field.page(), "application", "Calculator");',
      'activeToast(page, "Saved");',
      'page.keyboard.press("Escape");',
    ].map((code) => ({ code, filename: "packages/pwa/e2e/pages/party.page.ts" })),
    {
      code: 'page.getByRole("menu", { name: "Review" });',
      filename: "e2e/harness/activeScreen.ts",
    },
    'page.getByRole("heading", { name: "Expenses" });',
    'activeScreen(page).locator("h1");',
    'activeScreen(page).getByRole("heading");',
    'page.getByRole("heading", options);',
    'page.getByRole("heading", { ...options, level: 2 });',
    'frame.locator("main");',
    'page.locator("[data-stack-screen]:not([inert])");',
    "page.waitForURL(/settings/);",
    'await expect(page.getByRole("dialog")).toBeVisible();',
  ],
  invalid: [
    ...[
      'page.getByRole("button", { name: "Save" }).click()',
      'this.page.getByTestId("party")',
      'ctx.page.getByText("Saved")',
      'field.page().getByLabel("Amount")',
      'page["locator"]("[data-id]")',
      'this["page"].getByPlaceholder("Name")',
    ].map((code) => ({
      code,
      filename: "packages/pwa/e2e/pages/party.page.ts",
      errors: [{ messageId: "unscoped" }],
    })),
    {
      code: 'page.getByText("Saved")',
      filename: "e2e/harness/trizum.fixture.ts",
      errors: [{ messageId: "unscoped" }],
    },
    ...['page.click("button")', 'this.page.fill("input", "Amount")', 'page.$("main")'].map(
      (code) => ({
        code,
        filename: "e2e/expense.spec.ts",
        errors: [{ messageId: "unscoped" }],
      }),
    ),
    ...[
      'page.locator("h1")',
      'page.getByRole("heading")',
      'this.page.getByRole("heading", { level: 1 }).first()',
      "ctx.page.locator(`main`)",
      'this.page.locator("css=input:visible").first()',
    ].map((code) => ({
      code,
      errors: [{ messageId: "ambiguous" }],
    })),
    ...["page.waitForTimeout(500)", "target.page().waitForTimeout(duration)"].map((code) => ({
      code,
      errors: [{ messageId: "delay" }],
    })),
  ],
});
