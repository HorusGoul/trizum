// @vitest-environment jsdom
import { Repo } from "@automerge/automerge-repo";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRoute, createRouter, RouterProvider } from "@trizum/router";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, onTestFinished, vi } from "vite-plus/test";
import { PwaUIProvider } from "#src/components/PwaUIProvider.tsx";
import { ViewingAsProvider } from "#src/components/ViewingAsProvider.tsx";
import { createPartyHelperFactory } from "#src/hooks/useParty.ts";
import { RepoContext } from "#src/lib/automerge/RepoContext.ts";
import { createPartyAndJoin } from "#src/lib/createParty.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import type { Party } from "#src/models/party.ts";
import { getPartyListHandle } from "#src/models/partyList.ts";
import { Route as RootRoute } from "../__root.tsx";
import { Route as EditRoute } from "../party_.$partyId.expense.$expenseId_.edit/route.tsx";
import { Route } from "./route.tsx";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup({ isEditing = false, search = "" } = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );

  const i18n = initializeI18n("en");
  const repo = new Repo({ network: [] });

  const { partyId, creatorParticipantId } = await createPartyAndJoin({
    repo,
    partyListHandle: await getPartyListHandle(repo),
    values: { name: "Trip", currency: "EUR", creatorName: "Alice" },
  });

  const party = await repo.find<Party>(partyId);
  const helpers = createPartyHelperFactory({ recalculateBalances: async () => true })(repo, party);

  const expense = await helpers.addExpenseToParty({
    name: "Lunch",
    paidAt: new Date(),
    paidBy: { [creatorParticipantId]: 1200 },
    shares: { [creatorParticipantId]: { type: "divide", value: 1 } },
    photos: [],
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const partyPath = `/party/${partyId}`;
  const detailPath = `${partyPath}/expense/${encodeURIComponent(expense.id)}`;

  const path = isEditing ? `${detailPath}/edit` : detailPath;

  const detailOptions = {
    getParentRoute: () => RootRoute,
    id: "/party_/$partyId/expense/$expenseId",
    path: "/party/$partyId/expense/$expenseId",
    component: Route.options.component,
  };

  const editOptions = {
    getParentRoute: () => RootRoute,
    id: "/party_/$partyId/expense/$expenseId_/edit",
    path: "/party/$partyId/expense/$expenseId/edit",
    component: EditRoute.options.component,
    loader: EditRoute.options.loader,
    validateSearch: EditRoute.options.validateSearch,
  };

  const router = createRouter({
    context: { repo },
    routeTree: RootRoute.addChildren([
      Route.update(detailOptions),
      EditRoute.update(editOptions),
      createRoute({ getParentRoute: () => RootRoute, path: "/party/$partyId" }),
      createRoute({ getParentRoute: () => RootRoute, path: "/party/$partyId/timeline" }),
    ]),
    history: createMemoryHistory({ initialEntries: [path + search] }),
  });

  onTestFinished(async () => {
    await act(async () => root.unmount());
    container.remove();
    router.dispose();
    await repo.shutdown();
  });

  async function open() {
    await router.load();
    await act(async () =>
      root.render(
        <I18nProvider i18n={i18n}>
          <PwaUIProvider>
            <RepoContext value={repo}>
              <Suspense fallback={null}>
                <ViewingAsProvider>
                  <RouterProvider router={router} />
                </ViewingAsProvider>
              </Suspense>
            </RepoContext>
          </PwaUIProvider>
        </I18nProvider>,
      ),
    );
  }

  return { party, partyPath, expense, helpers, container, router, open };
}

it("offers recovery for a deleted expense link and goes back to the party on direct entry", async () => {
  const { partyPath, expense, helpers, container, router, open } = await setup();
  await helpers.removeExpense(expense.id);
  await open();

  expect(container.querySelector("h1")?.textContent).toBe("Expense not found");
  expect(container.querySelector('[aria-label="Menu"]')).toBeNull();
  expect(container.textContent).toContain("look for it in Timeline to restore it");

  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Go Back"]')!.click(),
  );
  expect(router.state.location.pathname).toBe(partyPath);
});

it.each([
  ["View expenses", "?tab=expenses"],
  ["Timeline", "/timeline"],
])("replaces the missing expense with %s", async (label, destination) => {
  const { partyPath, expense, helpers, container, router, open } = await setup();
  await helpers.removeExpense(expense.id);
  await open();

  const link = [...container.querySelectorAll("a")].find((item) => item.textContent === label);
  expect(link?.getAttribute("href")).toBe(partyPath + destination);
  await act(async () => link!.click());
  expect(router.state.location.href).toBe(partyPath + destination);
  expect(router.history.length).toBe(1);
});

it("reacts to deletion and restoration while the expense is open", async () => {
  const { expense, helpers, container, open } = await setup();
  await open();
  expect(container.querySelector("h1")?.textContent).toBe("Lunch");

  await act(async () => {
    await helpers.removeExpense(expense.id);
  });
  expect(container.querySelector("h1")?.textContent).toBe("Expense not found");
  expect(container.querySelector('[aria-label="Menu"]')).toBeNull();

  await act(async () => {
    await helpers.restoreExpense(expense);
  });
  expect(container.querySelector("h1")?.textContent).toBe("Lunch");
});

it("offers recovery when the expense is deleted while it is being edited", async () => {
  const { partyPath, expense, helpers, container, open } = await setup({ isEditing: true });
  await open();
  expect(container.querySelector("h1")?.textContent).toBe("Editing Lunch");

  await act(async () => {
    await helpers.removeExpense(expense.id);
  });
  expect(container.querySelector("h1")?.textContent).toBe("Expense not found");
  expect(container.querySelector(`a[href="${partyPath}/timeline"]`)).not.toBeNull();

  await act(async () => {
    await helpers.restoreExpense(expense);
  });
  expect(container.querySelector("h1")?.textContent).toBe("Editing Lunch");
});

it("shows the restored editor when the photo that was open is gone", async () => {
  const { expense, helpers, container, open } = await setup({
    isEditing: true,
    search: "?media=0",
  });

  await open();
  await act(async () => {
    await helpers.removeExpense(expense.id);
  });
  await act(async () => {
    await helpers.restoreExpense(expense);
  });
  expect(container.querySelector("h1")?.textContent).toBe("Editing Lunch");
  expect(document.querySelector("[data-media-gallery-overlay]")).toBeNull();
});

it("still offers recovery when the party has no expense chunks", async () => {
  const { party, container, open } = await setup();
  party.change((doc) => {
    doc.chunkRefs = [];
  });
  await open();
  expect(container.querySelector("h1")?.textContent).toBe("Expense not found");
});

it("opens a restored expense even when its original chunk is gone", async () => {
  const { party, expense, helpers, container, open } = await setup();
  await helpers.removeExpense(expense.id);
  party.change((doc) => {
    doc.chunkRefs = [];
  });
  await helpers.addExpenseToParty({ ...expense, name: "Dinner" });
  await helpers.restoreExpense(expense);

  await open();
  expect(container.querySelector("h1")?.textContent).toBe("Lunch");
});
