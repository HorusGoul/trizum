// @vitest-environment jsdom

import { act, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { ItemActions, type ItemAction } from "@trizum/ui/ItemActions";
import { RowButton } from "@trizum/ui/RowButton";
import { UIProvider } from "@trizum/ui/UIProvider";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // SAFETY: React uses this optional test-only flag to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // A mouse is the primary input, so the button opens the menu.
  window.matchMedia = vi.fn<typeof window.matchMedia>((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function render(node: ReactNode) {
  await act(async () =>
    root.render(
      <StrictMode>
        <UIProvider locale="en" spriteHref="/sprite.svg">
          {node}
        </UIProvider>
      </StrictMode>,
    ),
  );
}

function actionsButton() {
  return container.querySelector<HTMLButtonElement>('button[aria-label="Row actions"]')!;
}

test("opening and choosing an action notifies once each, and close end only after closing", async () => {
  const onAction = vi.fn<() => void>();
  const onOpenChange = vi.fn<(isOpen: boolean) => void>();
  const onCloseEnd = vi.fn<() => void>();
  const actions: ItemAction[] = [{ key: "edit", icon: "lucide.pencil", label: "Edit", onAction }];

  await render(
    <ItemActions
      actions={actions}
      label="Row actions"
      title="Row"
      longPressDescription="Hold for actions"
      placement="row"
      onOpenChange={onOpenChange}
      onCloseEnd={onCloseEnd}
    >
      <RowButton>Row</RowButton>
    </ItemActions>,
  );

  await act(async () => actionsButton().click());

  expect(onOpenChange.mock.calls).toEqual([[true]]);
  expect(onCloseEnd).not.toHaveBeenCalled();

  const item = document.querySelector<HTMLElement>('[role="menuitem"]')!;
  await act(async () => item.click());
  await act(async () => {});

  expect(onAction).toHaveBeenCalledOnce();
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  expect(onCloseEnd).toHaveBeenCalledOnce();
});

test("renders only the item when there are no actions", async () => {
  await render(
    <ItemActions
      actions={[]}
      label="Row actions"
      title="Row"
      longPressDescription="Hold for actions"
      placement="row"
    >
      <RowButton>Row</RowButton>
    </ItemActions>,
  );

  expect(container.querySelectorAll("button")).toHaveLength(1);
});
