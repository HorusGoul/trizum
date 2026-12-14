// @vitest-environment jsdom
import type { Updater } from "@tanstack/react-form";
import { I18nProvider } from "@lingui/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { ExpenseEditorShares } from "#src/lib/expenseEditor.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { ExpenseParticipantsSection } from "./ExpenseEditor.tsx";
import { PwaUIProvider } from "./PwaUIProvider.tsx";

const participants = ["Ana", "Ben", "Cara", "Dan", "Eva", "Fred", "José"].map((name) => ({
  id: name,
  name,
}));

const onSharesChange = vi.fn<(shares: Updater<ExpenseEditorShares>) => void>();
const onIncludeAllChange = vi.fn<(include: boolean) => void>();
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function render(shares: ExpenseEditorShares, people = participants) {
  await act(async () =>
    root.render(
      <I18nProvider i18n={initializeI18n("en")}>
        <PwaUIProvider>
          <ExpenseParticipantsSection
            participants={people}
            amount={30}
            calculatorAttachmentPhotoIds={[]}
            shares={shares}
            onSharesChange={onSharesChange}
            onIncludeAllChange={onIncludeAllChange}
          />
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );
}

function checkbox(label: string) {
  const match = [...container.querySelectorAll("label")].find((item) => item.textContent === label);
  const input = match?.querySelector<HTMLInputElement>('input[type="checkbox"]');

  if (!input) throw new Error(`Missing checkbox ${label}`);

  return input;
}

async function search(value: string) {
  const input = container.querySelector<HTMLInputElement>(
    'input[aria-label="Search participants"]',
  );

  if (!input) throw new Error("Missing participant search");

  await act(async () => {
    // SAFETY: React tracks input edits via the native value setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  return input;
}

test("search preserves hidden shares and the global include-all scope", async () => {
  const shares: ExpenseEditorShares = {
    Ana: { type: "exact", value: 500 },
    Ben: { type: "divide", value: 3 },
  };

  await render(shares);
  const input = await search(" JOSE ");
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });

  await act(async () => {
    input.dispatchEvent(enter);
  });
  expect(enter.defaultPrevented).toBe(true);
  expect(container.textContent).not.toContain("Ana");
  expect(checkbox("Include all (7)").indeterminate).toBe(true);
  expect(checkbox("Selected only (2)").checked).toBe(false);
  expect(onSharesChange).not.toHaveBeenCalled();
  await act(async () => checkbox("José").click());
  expect(onSharesChange).toHaveBeenCalledExactlyOnceWith({
    ...shares,
    José: { type: "divide", value: 1 },
  });
  await act(async () => checkbox("Include all (7)").click());
  expect(onIncludeAllChange).toHaveBeenCalledExactlyOnceWith(true);
});

test("selected only combines with search and can be cleared after removing the last match", async () => {
  await render({ Ana: { type: "divide", value: 1 } });
  await act(async () => checkbox("Selected only (1)").click());
  expect(container.textContent).not.toContain("Ben");
  await search("a");
  expect(container.textContent).not.toContain("Cara");
  await act(async () => checkbox("Ana").click());
  expect(onSharesChange).toHaveBeenCalledExactlyOnceWith({});
  await render({});
  expect(container.textContent).toContain("No matching participants");
  expect(checkbox("Selected only (0)").disabled).toBe(false);

  const clear = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Clear filters",
  );

  if (!clear) throw new Error("Missing clear filters action");
  await act(async () => clear.click());
  expect(checkbox("Ben").checked).toBe(false);
  expect(checkbox("Selected only (0)").checked).toBe(false);
});

test("a shrinking group never leaves a hidden search filtering a small list", async () => {
  await render({});
  await search("José");
  await render({}, participants.slice(0, 6));
  expect(container.querySelector('input[type="search"]')).toBeNull();
  expect(container.textContent).not.toContain("Selected only");
  expect(checkbox("Include all").checked).toBe(false);
  expect(checkbox("Ana").checked).toBe(false);
});
