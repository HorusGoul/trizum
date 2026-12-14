// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { PwaUIProvider } from "#src/components/PwaUIProvider.tsx";
import type { ExpenseTransferKind } from "#src/models/expenseTransferKind.ts";
import { ExpenseDeleteConfirmationDialog } from "./ExpenseDeleteConfirmationDialog.tsx";

let root: Root;

beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function openDialog(transferKind: ExpenseTransferKind | undefined) {
  const onConfirmAction = vi.fn<() => Promise<void>>().mockResolvedValue();
  const onOpenChange = vi.fn<(isOpen: boolean) => void>();

  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PwaUIProvider>
          <ExpenseDeleteConfirmationDialog
            isOpen
            transferKind={transferKind}
            onConfirmAction={onConfirmAction}
            onOpenChange={onOpenChange}
          />
        </PwaUIProvider>
      </I18nProvider>,
    );
  });

  const dialog = document.querySelector('[role="dialog"]')!;
  const description = document.getElementById(dialog.getAttribute("aria-describedby")!)!;

  const button = (label: string) =>
    [...dialog.querySelectorAll("button")].find((item) => item.textContent === label)!;

  return { description, button, onConfirmAction, onOpenChange };
}

test.each([
  ["cross-group-out", "The debt will count toward balances here again."],
  ["cross-group-in", "The debt will no longer count toward balances here."],
] as const)("explains %s deletion and defaults to Cancel", async (kind, effect) => {
  const { description, button, onConfirmAction, onOpenChange } = await openDialog(kind);
  expect(description.textContent).toContain("This removes only this party’s entry.");
  expect(description.textContent).toContain(effect);
  expect(description.textContent).toContain("The other party won’t change.");
  expect(description.textContent).toContain(
    "check the amount and date, and delete the matching entry",
  );
  await expect.poll(() => document.activeElement).toBe(button("Cancel"));
  await act(async () => button("Cancel").click());
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  expect(onConfirmAction).not.toHaveBeenCalled();
});

test("deletes only after explicit confirmation", async () => {
  const { button, onConfirmAction } = await openDialog("cross-group-in");
  expect(onConfirmAction).not.toHaveBeenCalled();
  await act(async () => button("Delete from this party").click());
  expect(onConfirmAction).toHaveBeenCalledOnce();
});

test.each([undefined, "settlement"] as const)("keeps the standard dialog for %s", async (kind) => {
  const { description, button } = await openDialog(kind);
  expect(description.textContent).toBe("You can restore this expense from Timeline.");
  expect(button("Delete expense")).toBeDefined();
});
