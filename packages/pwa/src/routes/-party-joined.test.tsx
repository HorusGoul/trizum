import { PwaUIProvider } from "#src/components/PwaUIProvider.js";
// @vitest-environment jsdom

import { ViewingAsProvider } from "#src/components/ViewingAsProvider.tsx";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { getHeads } from "@automerge/automerge/slim";
import { Activity, act, Suspense, useRef, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@lingui/react";
import { OpenFeatureProvider } from "@openfeature/react-sdk";
import { z } from "zod";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from "@trizum/router";
import { Repo } from "@automerge/automerge-repo";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { RepoContext } from "#src/lib/automerge/RepoContext.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { parseTricountData } from "#src/lib/tricountMigration.ts";
import { appWorker } from "#src/lib/appWorker/client.ts";
import { recalculatePartyBalances } from "#src/lib/recalculatePartyBalances.ts";
import { getPartyHelpers } from "#src/hooks/useParty.ts";
import { OpenImportedParty } from "./migrate_.tricount/-components/OpenImportedParty.tsx";
import { initializeI18n } from "#src/lib/i18n.ts";
import { trackDomTimers } from "#src/lib/testing/trackDomTimers.ts";
import { bindAnalytics, initializeAnalytics } from "#src/lib/analytics.ts";
import { getPartyListHandle } from "#src/models/partyList.ts";
import { PartyStatsView } from "#src/components/PartyStatsView.tsx";
import { calculateBalancesByParticipant, type Expense } from "#src/models/expense.ts";
import { loadVisiblePartyExpenseChunks } from "#src/lib/partyPaginatedExpenses.ts";
import { PaidBy } from "./party_.$partyId.expense.$expenseId/-components/PaidBy.tsx";
import { Shares } from "./party_.$partyId.expense.$expenseId/-components/Shares.tsx";
import { Route as PartyRoute } from "./party.$partyId/route.tsx";
import { ArchiveBalanceNotice } from "./party_.$partyId.settings/-components/ArchiveBalanceNotice.tsx";
import { Balances } from "./party.$partyId/-components/Balances.tsx";
import { ExpenseLog } from "./party.$partyId/-components/ExpenseLog.tsx";
import type { Party, PartyExpenseChunk, PartyExpenseChunkBalances } from "#src/models/party.ts";
import { Route as PayRoute } from "./party_.$partyId.pay/route.tsx";
import { BalanceActionItem } from "./party.$partyId/-components/BalanceActionItem.tsx";
import { Route as WhoRoute } from "./party_.$partyId.who.tsx";

let repo: Repo;
let root: Root;
let container: HTMLDivElement;
let unbind: (() => void) | undefined;
let clearDomTimers: () => void;

beforeEach(() => {
  localStorage.clear();
  clearDomTimers = trackDomTimers();
  repo = new Repo({ network: [] });
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubEnv("VITE_APP_ENABLE_ANALYTICS", "true");
  vi.stubEnv("VITE_APP_ANALYTICS_URL", "https://analytics.example");
  // SAFETY: React uses this optional test-only global to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  unbind?.();
  unbind = undefined;
  container.remove();
  await repo.shutdown();
  clearDomTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setup(
  joined = false,
  loader?: () => Promise<void>,
  component?: () => ReactElement,
  initialEntry?: (partyId: Party["id"]) => string,
) {
  const profile = await getPartyListHandle(repo);

  const party = repo.create<Party>({
    // SAFETY: The allocated document ID replaces the placeholder before rendering.
    id: "" as Party["id"],
    type: "party",
    name: "Trip",
    description: "",
    currency: "EUR",
    participants: { alice: { id: "alice", name: "Alice" }, bob: { id: "bob", name: "Bob" } },
    chunkRefs: [],
  });

  party.change((doc) => {
    doc.id = party.documentId;
  });

  if (joined)
    profile.change((doc) => {
      doc.parties[party.documentId] = true;
      doc.participantInParties[party.documentId] = "alice";
    });
  await documentCache.readAsync(repo, profile.documentId);
  await documentCache.readAsync(repo, party.documentId);

  const fetcher = vi.fn<typeof fetch>(async (_input, init) =>
    init?.method === "POST"
      ? new Response(null, { status: 204 })
      : new Response(
          'globalThis["__insightflare_tracker_runtime_config__"] = {"siteId":"9cf3da44-3ae9-478d-95aa-7015e864557e","collectToken":"test.token.signature"};\n',
        ),
  );

  vi.stubGlobal("fetch", fetcher);
  initializeAnalytics(["/party/$partyId/who", "/party/$partyId"]);
  unbind = bindAnalytics(profile, () => `/party/${party.documentId}/who`);

  const rootRoute = createRootRouteWithContext<{ repo: Repo }>()({});

  const whoRouteOptions = {
    getParentRoute: () => rootRoute,
    id: "/party_/$partyId/who",
    path: "/party/$partyId/who",
    loader: WhoRoute.options.loader,
    component: WhoRoute.options.component,
  };

  const whoRoute = WhoRoute.update(whoRouteOptions);

  const payRouteOptions = {
    getParentRoute: () => rootRoute,
    id: "/party_/$partyId/pay",
    path: "/party/$partyId/pay",
    loader: PayRoute.options.loader,
    component: PayRoute.options.component,
  };

  const payRoute = PayRoute.update(payRouteOptions);

  const partyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/party/$partyId",
    loader,
    component,
  });

  const router = createRouter({
    context: { repo },
    routeTree: rootRoute.addChildren([
      whoRoute,
      payRoute,
      partyRoute,
      createRoute({ getParentRoute: () => rootRoute, path: "/" }),
    ]),
    history: createMemoryHistory({
      initialEntries: [
        initialEntry
          ? initialEntry(party.documentId)
          : `/party/${party.documentId}/who?redirectTo=${encodeURIComponent(`/party/${party.documentId}`)}`,
      ],
    }),
  });

  await router.load();
  await act(async () =>
    root.render(
      <OpenFeatureProvider>
        <I18nProvider i18n={initializeI18n("en")}>
          <PwaUIProvider>
            <RepoContext value={repo}>
              <Suspense fallback="Loading">
                <ViewingAsProvider>
                  <RouterProvider router={router} />
                </ViewingAsProvider>
              </Suspense>
            </RepoContext>
          </PwaUIProvider>
        </I18nProvider>
      </OpenFeatureProvider>,
    ),
  );

  const events = () =>
    fetcher.mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([, init]) =>
        z
          .object({ kind: z.string(), eventName: z.string().optional() })
          .parse(JSON.parse(z.string().parse(init?.body))),
      )
      .filter((payload) => payload.kind === "custom_event")
      .map((payload) => payload.eventName);

  return { profile, party, router, events };
}

async function select(name: string) {
  const radio = [...container.querySelectorAll("label")].find((label) =>
    label.textContent?.includes(name),
  );

  expect(radio).toBeDefined();
  await act(async () => radio!.click());
}

function findButton(name: string) {
  return [...document.querySelectorAll("button")].find((element) => element.textContent === name);
}

/** Opens the "Join as someone new" sheet and returns its name input. */
async function openAddSelf() {
  const button = findButton("Join as someone new");

  expect(button).toBeDefined();
  await act(async () => button!.click());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());

  return document.querySelector<HTMLInputElement>('[role="dialog"] input[autocomplete="name"]')!;
}

async function typeName(input: HTMLInputElement, value: string) {
  await act(async () => {
    // SAFETY: React listens to the native value setter; HTMLInputElement always defines it.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function joinParty() {
  const button = findButton("Join party");

  expect(button).toBeDefined();
  await act(async () => button!.click());
}

async function submit() {
  const save = container.querySelector<HTMLButtonElement>('button[aria-label="Save"]');
  expect(save).not.toBeNull();
  await act(async () => save!.click());
}

async function press(name: string) {
  const button = findButton(name);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

async function confirmSwitch() {
  await press("Switch my identity to Bob");
  await vi.waitFor(() =>
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Switch identity to Bob?",
    ),
  );
  await press("Switch identity to Bob");
}

function PerspectiveProbe() {
  const {
    currentParticipant,
    viewingParticipant,
    personalMode,
    setViewingPersonalMode,
    clearViewingParticipant,
  } = useViewingParticipant();

  return (
    <>
      <output>
        {[currentParticipant.name, viewingParticipant.name, String(personalMode)].join("/")}
      </output>
      <button type="button" onClick={() => setViewingPersonalMode(!personalMode)}>
        Filter
      </button>
      <button type="button" onClick={clearViewingParticipant}>
        Reset
      </button>
    </>
  );
}

it("keeps the perspective and filter across screens without changing either document", async () => {
  const { profile, party, router, events } = await setup(true, undefined, PerspectiveProbe);
  const heads = () => [getHeads(profile.doc()), getHeads(party.doc())];
  const before = heads();
  expect(container.textContent).toContain("Viewing as yourself (Alice)");
  await select("Bob");
  expect(container.querySelector('button[aria-label="Save"]')).toBeNull();
  await press("Switch my identity to Bob");
  await press("Cancel");
  await press("View as Bob (read-only)");
  expect(container.textContent).toContain("Alice/Bob/false");
  await press("Filter");
  expect(container.textContent).toContain("Alice/Bob/true");
  await act(async () => router.navigate({ href: "/" }));
  await act(async () => router.navigate({ href: `/party/${party.documentId}` }));
  expect(container.textContent).toContain("Alice/Bob/true");
  await act(async () => router.navigate({ href: `/party/${party.documentId}/who` }));
  expect(container.textContent).toContain("BobViewing");
  await select("Alice");
  await press("Back to my view (Alice)");
  await vi.waitFor(() => expect(container.textContent).toContain("Alice/Alice/false"));
  expect(heads()).toEqual(before);
  expect(events()).toEqual([]);
});

it("discards the previous view when identity syncs while the party is closed", async () => {
  const { profile, party, router } = await setup(true, undefined, PerspectiveProbe);
  await select("Bob");
  await press("View as Bob (read-only)");
  await press("Filter");
  await act(async () => router.navigate({ href: "/" }));

  for (const id of ["bob", "alice"]) {
    await act(async () => {
      profile.change((doc) => {
        doc.participantInParties[party.documentId] = id;
      });
    });
  }

  await act(async () => router.navigate({ href: `/party/${party.documentId}` }));
  expect(container.textContent).toContain("Alice/Alice/false");
});

it("falls back to the real participant if the viewed participant disappears", async () => {
  const { party } = await setup(true, undefined, PerspectiveProbe);
  await select("Bob");
  await press("View as Bob (read-only)");
  await press("Filter");
  await act(async () => {
    party.change((doc) => {
      delete doc.participants.bob;
    });
  });
  expect(container.textContent).toContain("Alice/Alice/false");
});

it("filters more than six active names before joining and keeps the selected name visible", async () => {
  const { party, profile } = await setup();
  await act(async () => {
    party.change((doc) => {
      for (const id of ["C", "D", "E", "F"]) doc.participants[id] = { id, name: id };
      doc.participants.g = { id: "g", name: "Grace", isArchived: true };
    });
  });
  expect(container.querySelector('input[type="search"]')).toBeNull();
  await act(async () => {
    party.change((doc) => {
      doc.participants.g!.isArchived = false;
    });
  });

  expect(container.textContent).not.toContain("Search participants");
  const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect(search.placeholder).toBe("Search participants");
  expect(search.getAttribute("aria-label")).toBe("Search participants");
  expect(search.form).toBeNull();
  await typeName(search, "  RaC  ");
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(1);
  const result = () => container.querySelector<HTMLInputElement>('input[type="radio"]')!;
  expect(result().tabIndex).toBe(0);
  await act(async () => result().focus());
  await select("Grace");
  await act(async () => search.focus());
  await typeName(search, "Bob");
  expect(result().value).toBe("bob");
  expect(result().tabIndex).toBe(0);
  expect(container.querySelector("output")?.textContent).toBe("Grace");
  expect(container.querySelector('button[aria-label="Save"]')).not.toBeNull();
  await typeName(search, "");
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(7);
  expect(container.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value).toBe("g");
  await submit();
  expect(profile.doc().participantInParties[party.documentId]).toBe("g");
});

it("offers joining as someone new when no participant matches the search", async () => {
  const { party } = await setup();
  await act(async () => {
    party.change((doc) => {
      for (const id of ["C", "D", "E", "F", "G"]) doc.participants[id] = { id, name: id };
    });
  });
  await typeName(container.querySelector<HTMLInputElement>('input:not([type="radio"])')!, "Zoe");
  expect(container.querySelector('input[type="radio"]')).toBeNull();
  expect(container.textContent).toContain("No matching participants");
  expect(container.querySelector('button[aria-label="Save"]')).toBeNull();
  expect(await openAddSelf()).not.toBeNull();
});

it("offers search in large parties and clears the local filter on a confirmed switch", async () => {
  const { party, profile, router, events } = await setup(true, undefined, PerspectiveProbe);
  await act(async () => {
    party.change((doc) => {
      for (const id of ["C", "D", "E", "F", "G"]) doc.participants[id] = { id, name: id };
    });
  });
  const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  await typeName(search, "bob");
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(1);
  await select("Bob");
  await press("View as Bob (read-only)");
  await press("Filter");
  await act(async () => router.navigate({ href: `/party/${party.documentId}/who` }));
  await confirmSwitch();
  await vi.waitFor(() => expect(container.textContent).toContain("Bob/Bob/false"));
  expect(profile.doc().participantInParties[party.documentId]).toBe("bob");
  expect(events()).toEqual(["party_participant_switched"]);
});

it("retries a confirmed switch after a failed profile flush without counting it twice", async () => {
  const { events } = await setup(true, undefined, PerspectiveProbe);
  await select("Bob");
  vi.spyOn(repo, "flush").mockRejectedValueOnce(new Error("Offline"));
  await confirmSwitch();
  expect(events()).toEqual([]);
  await press("Retry");
  await vi.waitFor(() => expect(container.textContent).toContain("Bob/Bob/false"));
  expect(events()).toEqual(["party_participant_switched"]);
});

it("counts a join once and does not count revisiting or switching as another join", async () => {
  const { party, router, events } = await setup();
  expect(container.textContent).toContain("Who are you?");
  await select("Alice");
  expect(container.textContent).not.toContain("View as");
  await submit();
  await vi.waitFor(() => expect(events()).toEqual(["party_joined"]));
  await act(async () => {
    await router.navigate({ href: `/party/${party.documentId}/who` });
  });
  await select("Bob");
  await confirmSwitch();
  await vi.waitFor(() => expect(events()).toEqual(["party_joined", "party_participant_switched"]));
});

it.each(["legacy", "Tricount"])(
  "shows %s namesakes’ balances before and after confirming a join",
  async (source) => {
    const { profile, party, events, router } = await setup();
    const partyId = party.documentId;

    const imported = source === "Tricount";
    const first = imported ? "TCM_1" : "alice";
    const second = imported ? "TCM_2" : "bob";

    const parsed = imported
      ? parseTricountData({
          Response: [
            {
              Registry: {
                id: 1,
                title: "Trip",
                currency: "EUR",
                description: null,
                memberships: [1, 2].map((id) => ({
                  RegistryMembershipNonUser: { id, alias: { display_name: "Alex" } },
                })),
                all_registry_entry: [],
              },
              Token: { token: "test" },
              UserPerson: { id: 1 },
            },
          ],
        }).party.participants
      : null;

    const participants: Party["participants"] = parsed
      ? Object.fromEntries(
          Object.values(parsed).map(({ id, name, importedAlias }) => [
            id,
            importedAlias ? { id, name, importedAlias } : { id, name },
          ]),
        )
      : { alice: { id: first, name: "Alex" }, bob: { id: second, name: "Alex" } };

    const dinner: Expense = {
      id: "dinner:chunk",
      name: "Dinner",
      paidAt: new Date(),
      paidBy: { [first]: 2000 },
      shares: { [second]: { type: "divide", value: 1 } },
      photos: [],
      __hash: "dinner",
    };

    const balances = repo.create<PartyExpenseChunkBalances>({
      id: partyId,
      partyId,
      type: "expenseChunkBalances",
      balances: calculateBalancesByParticipant([dinner], participants),
    });

    await act(async () => {
      profile.change((doc) => {
        doc.paymentMethods = { venmo: "my-private-handle" };
      });
      party.change((doc) => {
        doc.participants = participants;
        doc.participants[first]!.paymentMethods = { venmo: "other-private-handle" };
        doc.chunkRefs.push({
          chunkId: partyId,
          balancesId: balances.documentId,
          createdAt: new Date(),
        });
      });
    });

    const heads = () => [getHeads(profile.doc()), getHeads(party.doc())];
    const before = heads();
    expect(container.textContent).toContain("Is owed €20.00");
    expect(container.textContent).toContain("Owes €20.00");
    expect(container.textContent).not.toContain("private-handle");
    await select("Is owed");
    await submit();
    const dialog = () => document.querySelector('[role="dialog"]')?.textContent;
    expect(dialog()).toContain("Is owed €20.00");
    expect(dialog()).not.toContain("private-handle");
    await press("Cancel");
    expect(heads()).toEqual(before);
    expect(events()).toEqual([]);

    await select("Owes");
    await submit();
    expect(dialog()).toContain("Owes €20.00");
    expect(heads()).toEqual(before);
    await press("This is me");
    await vi.waitFor(() => expect(events()).toEqual(["party_joined"]));
    expect(profile.doc().participantInParties[partyId]).toBe(second);
    expect(party.doc().participants[second]!.paymentMethods).toEqual({
      venmo: "my-private-handle",
    });
    expect(party.doc().participants[first]!.paymentMethods).toEqual({
      venmo: "other-private-handle",
    });

    await act(async () => {
      await router.navigate({ href: `/party/${partyId}/who` });
    });
    expect(container.textContent).toContain("Switch perspective");
    expect(container.textContent).toContain("Owes €20.00");
    await select("Is owed €20.00");
    await press("Switch my identity to Alex");
    expect(dialog()).toContain("Is owed €20.00");
    expect(dialog()).not.toContain("private-handle");
    await press("Cancel");
    expect(profile.doc().participantInParties[partyId]).toBe(second);
  },
);

it("keeps the namesake number without claiming a balance until import balances are ready", async () => {
  const second = { id: "bob", name: "Alex (2)", importedAlias: "Alex" };
  const worker = vi.spyOn(appWorker, "recalculateBalances").mockResolvedValue(false);

  const { party, router } = await setup(false, undefined, () => (
    <OpenImportedParty
      partyId={party.documentId}
      participant={second}
      option={2}
      onLockChange={() => {}}
    />
  ));

  await act(async () => {
    party.change((doc) => {
      doc.participants.alice.name = "Alex";
      doc.participants.bob = second;
    });
    await getPartyHelpers(repo, party, { skipTimeline: true }).addExpenseToParty({
      name: "Dinner",
      paidAt: new Date(),
      paidBy: { alice: 2000 },
      shares: { bob: { type: "divide", value: 1 } },
      photos: [],
    });
    await router.navigate({ href: `/party/${party.documentId}` });
  });

  const dialog = () => document.querySelector('[role="dialog"]')?.textContent;

  await press("Join as Alex (2)");
  expect(dialog()).toContain("Option 2");
  expect(dialog()).not.toMatch(/Settled up|Owes|Is owed/);
  await press("Cancel");

  worker.mockImplementation((id) => recalculatePartyBalances(repo, id));
  await press("Join as Alex (2)");
  await vi.waitFor(() => expect(dialog()).toContain("Option 2 · Owes €20.00"));
});

it("numbers similar names even with equal balances and allows joining separately", async () => {
  const { profile, party } = await setup();
  await act(async () => {
    party.change((doc) => {
      doc.participants.alice.name = "Alex";
      doc.participants.bob.name = " ÁLEX ";
      doc.participants.old = { id: "old", name: "Alex", isArchived: true };
    });
  });
  expect(container.textContent).toContain("Option 1");
  expect(container.textContent).toContain("Option 2");
  expect(container.textContent).not.toContain("Option 3");
  await select("Option 2");
  await submit();
  await press("Cancel");
  const input = await openAddSelf();
  await typeName(input, "Alex C.");
  await joinParty();
  const id = profile.doc().participantInParties[party.documentId];
  expect(party.doc().participants[id].name).toBe("Alex C.");
  expect(party.doc().participants.alice.name).toBe("Alex");
  expect(party.doc().participants.bob.name).toBe(" ÁLEX ");
});

it("shares receiving methods with a newly joined group", async () => {
  const { profile, party } = await setup();

  const methods = {
    paypal: "https://paypal.me/Alice123",
    venmo: "https://venmo.com/u/alice",
    other: "Wise: alice@example.com",
  };

  await act(async () =>
    profile.change((doc) => {
      doc.paymentMethods = methods;
    }),
  );
  await select("Alice");
  await submit();
  expect(party.doc().participants.alice?.paymentMethods).toEqual(methods);
  expect(party.doc().participants.bob?.paymentMethods).toBeUndefined();
});

it("does not count opening an existing membership as a join", async () => {
  const { profile, party, events } = await setup(true);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    profile.change((doc) => {
      doc.username = "Updated profile";
    });
    party.change((doc) => {
      doc.name = "Updated trip";
    });
  });
  expect(events()).toEqual([]);
  await select("Bob");
  await confirmSwitch();
  await vi.waitFor(() => expect(events()).toEqual(["party_participant_switched"]));
});

it("uses membership received while the form is open instead of counting another join", async () => {
  const { profile, party, events } = await setup();
  const replica = repo.clone(profile);
  replica.change((doc) => {
    doc.parties[party.documentId] = true;
    doc.participantInParties[party.documentId] = "alice";
  });
  await act(async () => {
    profile.merge(replica);
  });
  await select("Bob");
  await confirmSwitch();
  await vi.waitFor(() => expect(events()).toEqual(["party_participant_switched"]));
});

it("does not count saving the join form twice while navigation is pending as two joins", async () => {
  let finishNavigation!: () => void;

  const { profile, party, router, events } = await setup(
    false,
    () =>
      new Promise<void>((resolve) => {
        finishNavigation = resolve;
      }),
  );

  try {
    await select("Alice");
    await submit();
    expect(profile.doc().participantInParties[party.documentId]).toBe("alice");
    expect(router.state.status).toBe("pending");
    // The Save button is hidden while navigation is pending, so submit the form directly,
    // as pressing Enter would.
    await act(async () => container.querySelector("form")!.requestSubmit());
    await vi.waitFor(() => expect(events()).toEqual(["party_joined"]));
    expect(Object.keys(party.doc().participants)).toEqual(["alice", "bob"]);
  } finally {
    await act(async () => finishNavigation());
  }
});

it("keeps a membership synced while adding myself instead of adding a duplicate", async () => {
  const { profile, party, router, events } = await setup();

  await openAddSelf();

  const replica = repo.clone(profile);
  replica.change((doc) => {
    doc.parties[party.documentId] = true;
    doc.participantInParties[party.documentId] = "alice";
  });
  await act(async () => {
    profile.merge(replica);
  });

  await joinParty();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(Object.keys(party.doc().participants)).toEqual(["alice", "bob"]);
  expect(profile.doc().participantInParties[party.documentId]).toBe("alice");
  expect(events()).toEqual([]);
});

it("locks the choice once it is saved and only opening the party failed", async () => {
  const { profile, party, router, events } = await setup();
  const navigateSpy = vi.spyOn(router, "navigate").mockRejectedValueOnce(new Error("Offline"));

  await select("Alice");
  await submit();
  await vi.waitFor(() => expect(events()).toEqual(["party_joined"]));
  expect(profile.doc().participantInParties[party.documentId]).toBe("alice");

  // A retry only opens the party, so changing the choice would be silently ignored.
  const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

  expect(radios.length).toBeGreaterThan(0);
  expect(radios.every((radio) => radio.disabled)).toBe(true);

  navigateSpy.mockRestore();
  await submit();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(events()).toEqual(["party_joined"]);
});

it("switching to adding myself after a failed save leaves the first choice untouched", async () => {
  const { profile, party, router, events } = await setup();

  await act(async () =>
    profile.change((doc) => {
      doc.phone = "+34612345678";
    }),
  );

  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  const flushSpy = vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(profile.documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });

  await select("Alice");
  await submit();
  await vi.waitFor(() => expect(flushSpy).toHaveBeenCalled());
  expect(party.doc().participants.alice?.phone).toBe("+34612345678");

  const nameInput = await openAddSelf();

  await typeName(nameInput, "Dani");
  await joinParty();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));

  const membership = profile.doc().participantInParties[party.documentId];

  expect(membership).not.toBe("alice");
  expect(party.doc().participants[membership!]?.name).toBe("Dani");
  expect(party.doc().participants.alice).toEqual({ id: "alice", name: "Alice" });
  expect(events()).toEqual(["party_joined"]);
});

it("offers joining as someone new outside the list of participants", async () => {
  await setup();

  const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

  // The list only holds people already in the party.
  expect(radios.map((radio) => radio.closest("label")?.textContent)).toEqual(["Alice", "Bob"]);
  expect(container.textContent).toContain("Not on the list?");
  expect(findButton("Join as someone new")?.getAttribute("aria-haspopup")).toBe("dialog");
});

it("requires a name to join as someone new and suggests the profile name", async () => {
  const { profile, party, router, events } = await setup();

  let nameInput = await openAddSelf();

  expect(nameInput.value).toBe("");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
    "Everyone in Trip will see this name.",
  );

  await joinParty();

  expect(nameInput.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(nameInput);
  expect(profile.doc().participantInParties[party.documentId]).toBeUndefined();
  expect(Object.keys(party.doc().participants)).toEqual(["alice", "bob"]);

  await act(async () =>
    profile.change((doc) => {
      doc.username = "Carla";
    }),
  );

  // Reopening suggests the profile name, as nothing was typed yet.
  await act(async () =>
    document
      .querySelector('[role="dialog"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

  nameInput = await openAddSelf();
  expect(nameInput.value).toBe("Carla");

  await joinParty();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));

  const membership = profile.doc().participantInParties[party.documentId];

  expect(party.doc().participants[membership!]?.name).toBe("Carla");
  expect(events()).toEqual(["party_joined"]);
});

it("keeps the sheet open with the name locked once joining is saved and only opening failed", async () => {
  const { profile, party, router, events } = await setup();
  const navigateSpy = vi.spyOn(router, "navigate").mockRejectedValueOnce(new Error("Offline"));

  const nameInput = await openAddSelf();

  await typeName(nameInput, "Eli");
  await joinParty();
  await vi.waitFor(() => expect(events()).toEqual(["party_joined"]));

  const membership = profile.doc().participantInParties[party.documentId];

  expect(party.doc().participants[membership!]?.name).toBe("Eli");

  // A retry only opens the party, so editing the name would be silently ignored.
  await vi.waitFor(() => expect(nameInput.disabled).toBe(true));
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(findButton("Join party")?.disabled).toBe(false);

  navigateSpy.mockRestore();
  await joinParty();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(profile.doc().participantInParties[party.documentId]).toBe(membership);
  expect(Object.keys(party.doc().participants)).toHaveLength(3);
  expect(events()).toEqual(["party_joined"]);
});

it("does not offer the participant a failed join added as someone to pick", async () => {
  const { profile, party } = await setup();
  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(profile.documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });

  const nameInput = await openAddSelf();

  await typeName(nameInput, "Dani");
  await joinParty();
  await vi.waitFor(() => expect(nameInput.disabled).toBe(false));

  // The failed join's participant is still in the party, waiting for a retry.
  expect(Object.keys(party.doc().participants)).toHaveLength(3);

  await act(async () =>
    document
      .querySelector('[role="dialog"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

  const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

  // Picking it would remove it, as picking someone gives up the unfinished join.
  expect(radios.map((radio) => radio.closest("label")?.textContent)).toEqual(["Alice", "Bob"]);
});

it("locks the choice from the first tap while it is stored and opened", async () => {
  let finishNavigation!: () => void;

  const { party, router } = await setup(
    false,
    () =>
      new Promise<void>((resolve) => {
        finishNavigation = resolve;
      }),
  );

  try {
    await select("Alice");
    await submit();
    expect(router.state.status).toBe("pending");

    const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

    expect(radios.length).toBeGreaterThan(0);
    expect(radios.every((radio) => radio.disabled)).toBe(true);
    expect(findButton("Join as someone new")?.disabled).toBe(true);
    expect(Object.keys(party.doc().participants)).toEqual(["alice", "bob"]);
  } finally {
    await act(async () => finishNavigation());
  }
});

it("rejects Pay links with invalid amounts in minor units", async () => {
  const { router, party } = await setup(true);

  const payMatch = (amount: number) =>
    router
      .matchRoutes(`/party/${party.documentId}/pay`, { fromId: "alice", toId: "bob", amount })
      .at(-1);

  for (const amount of [-3000, 0, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(payMatch(amount)?.searchError).toHaveProperty("message", "Missing search params");
  }

  expect(payMatch(3000)?.search).toEqual({ fromId: "alice", toId: "bob", amount: 3000 });
});

it("keeps another pair’s debt read-only when viewing as the debtor or opening Pay directly", async () => {
  function Debt() {
    return (
      <BalanceActionItem fromId="bob" toId="carol" amount={-3000} onExplain={vi.fn<() => void>()} />
    );
  }

  const { party, profile, router } = await setup(true, undefined, Debt);
  await act(async () => {
    party.change((doc) => {
      doc.participants.carol = { id: "carol", name: "Carol" };
    });
  });
  const partyId = party.documentId;

  const dinner: Expense = {
    id: "dinner:chunk",
    name: "Dinner",
    paidAt: new Date(),
    paidBy: { carol: 3000 },
    shares: { bob: { type: "divide", value: 1 } },
    photos: [],
    __hash: "dinner",
  };

  const balances = repo.create<PartyExpenseChunkBalances>({
    id: partyId,
    partyId,
    type: "expenseChunkBalances",
    balances: calculateBalancesByParticipant([dinner], party.doc().participants),
  });

  await documentCache.readAsync(repo, balances.documentId);
  await act(async () => {
    party.change((doc) => {
      doc.chunkRefs.push({
        chunkId: partyId,
        balancesId: balances.documentId,
        createdAt: new Date(),
      });
    });
  });
  await select("Bob");
  await press("View as Bob (read-only)");
  const card = container.querySelector('[data-testid="balance-action-card"]');
  expect(card?.textContent).toContain("Bob");
  expect(card?.textContent).toContain("Carol");
  expect(card?.textContent).toContain("€30.00");
  expect(card?.querySelectorAll("button")).toHaveLength(1);
  expect(card?.querySelector("button")?.textContent).toContain("Why Carol?");

  await act(async () =>
    router.navigate({ href: `/party/${party.documentId}/pay?fromId=bob&toId=carol&amount=3000` }),
  );
  const recordButton = "Record €30.00";
  expect(container.textContent).toContain("Only the payer or recipient");
  expect(findButton(recordButton)).toBeUndefined();

  for (const id of ["bob", "carol", "alice"]) {
    await act(async () => {
      profile.change((doc) => {
        doc.participantInParties[party.documentId] = id;
      });
    });
    expect(!!findButton(recordButton)).toBe(id !== "alice");
  }

  await act(async () => {
    profile.change((doc) => {
      doc.participantInParties[partyId] = "bob";
    });
  });
  // A failed chunk lookup must release the submission lock for the next press.
  const lookup = vi.spyOn(repo, "find");

  for (let attempt = 1; attempt <= 2; attempt++) {
    lookup.mockRejectedValueOnce(new Error("Chunk unavailable"));
    await press(recordButton);
    expect(lookup).toHaveBeenCalledTimes(attempt);
    expect(findButton(recordButton)?.disabled).toBe(false);
  }

  lookup.mockRestore();
  await act(async () => {
    balances.change((doc) => {
      doc.balances = calculateBalancesByParticipant([], party.doc().participants);
    });
  });
  expect(container.textContent).toContain("This payment has changed");
  expect(findButton(recordButton)).toBeUndefined();
});

it("shows the viewed impact, debts and badges while keeping payment actions on the real identity", async () => {
  const dinner: Expense = {
    id: "dinner:chunk",
    name: "Dinner",
    paidAt: new Date(),
    paidBy: { alice: 9000, bob: 1000 },
    shares: { alice: { type: "divide", value: 1 }, bob: { type: "divide", value: 1 } },
    photos: [],
    __hash: "dinner",
  };

  const expenses: Expense[] = [
    dinner,
    {
      ...dinner,
      id: "taxi:chunk",
      name: "Taxi",
      paidBy: { carol: 2000, dave: 2000 },
      shares: { carol: { type: "divide", value: 1 }, dave: { type: "divide", value: 1 } },
      __hash: "taxi",
    },
  ];

  function PartyViews() {
    const ref = useRef<HTMLDivElement>(null);

    return (
      <>
        <PerspectiveProbe />
        <section id="expenses">
          <ExpenseLog onInvite={() => {}} />
        </section>
        <section id="balances">
          <Balances panelRef={ref} sortedBy="name" onRefresh={() => Promise.resolve()} />
        </section>
        <section id="detail">
          <PaidBy paidBy={dinner.paidBy} />
          <Shares {...dinner} />
        </section>
        <section id="stats">
          <PartyStatsView scrollElementRef={ref} />
        </section>
      </>
    );
  }

  const { party, profile } = await setup(true, undefined, PartyViews);
  const partyId = party.documentId;
  const createdAt = new Date();

  await act(async () => {
    party.change((doc) => {
      doc.participants.carol = { id: "carol", name: "Carol" };
      doc.participants.dave = { id: "dave", name: "Dave" };
    });
  });

  const chunk = repo.create<PartyExpenseChunk>({
    id: partyId,
    partyId,
    type: "expenseChunk",
    createdAt,
    expenses,
    maxSize: 100,
  });

  const balances = repo.create<PartyExpenseChunkBalances>({
    id: partyId,
    partyId,
    type: "expenseChunkBalances",
    balances: calculateBalancesByParticipant(expenses, party.doc().participants),
  });

  await loadVisiblePartyExpenseChunks(repo, [chunk.documentId]);
  await documentCache.readAsync(repo, balances.documentId);
  await act(async () => {
    party.change((doc) => {
      doc.chunkRefs.push({ chunkId: chunk.documentId, balancesId: balances.documentId, createdAt });
      doc.participants.bob.personalMode = true;
    });
  });
  const before = [getHeads(profile.doc()), getHeads(party.doc())];
  await select("Bob");
  await press("View as Bob (read-only)");
  const content = (id: string) => container.querySelector("#" + id)?.textContent;
  await vi.waitFor(() => expect(content("expenses")).toContain("Impact on Bob's balance:"));
  expect(content("expenses")).toContain("-€40.00");
  expect(content("expenses")).toContain("Taxi");
  expect(content("balances")).toContain("Balances");
  expect(content("balances")).toContain("Bob owes ");
  expect(content("balances")).toContain("Alice");
  expect(container.querySelector('button[aria-label^="Received "]')).not.toBeNull();
  expect(content("balances")).not.toContain("Transfer to another party");

  expect(content("balances")).not.toContain("Viewing");
  expect(content("balances")).not.toContain("Me");

  expect(content("stats")).toContain("Alice");
  expect(content("stats")).toContain("Bob");
  expect(content("stats")).not.toContain("Me");
  expect(content("stats")).not.toContain("Viewing");
  expect(content("detail")).toContain("Me");
  expect(content("detail")?.match(/BobViewing/g)).toHaveLength(2);
  await press("Filter");
  expect(content("expenses")).not.toContain("Taxi");
  expect(content("expenses")).toContain("Dinner");
  await press("Reset");
  expect(content("expenses")).toContain("Impact on my balance:");
  expect(content("expenses")).toContain("Taxi");
  expect(content("balances")).toContain("You get back ");
  expect(container.querySelector('button[aria-label^="Received "]')).not.toBeNull();
  expect(content("stats")).not.toContain("Viewing");
  expect([getHeads(profile.doc()), getHeads(party.doc())]).toEqual(before);
});

async function openLeaveDialog() {
  const menu = container.querySelector<HTMLButtonElement>('button[aria-label="Menu"]')!;
  await act(async () => menu.click());

  const leave = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === "Leave party",
  );

  expect(leave).toBeDefined();
  await act(async () => leave!.click());
  await vi.waitFor(() =>
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Leave Trip?"),
  );

  return document.querySelector('[role="dialog"]')!;
}

it("keeps the membership until leaving the party is confirmed", async () => {
  const PartyScreen = PartyRoute.options.component!;

  const { profile, party, router, events } = await setup(
    true,
    undefined,
    () => <PartyScreen />,
    (id) => `/party/${id}?tab=expenses`,
  );

  const partyId = party.documentId;
  const before = [getHeads(profile.doc()), getHeads(party.doc())];
  const dialog = await openLeaveDialog();
  const description = document.getElementById(dialog.getAttribute("aria-describedby")!)!;
  expect(description.textContent).toContain("This party will disappear from your list.");
  expect(description.textContent).toContain("Your expenses and balance will stay in the party.");
  expect(description.textContent).toContain("To rejoin, use the party link or code.");
  expect(description.textContent).not.toContain("still owe");
  await press("Cancel");
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
  expect(router.state.location.pathname).toBe(`/party/${partyId}`);
  expect([getHeads(profile.doc()), getHeads(party.doc())]).toEqual(before);
  expect(events()).toEqual([]);

  await openLeaveDialog();
  await press("Leave party");
  await vi.waitFor(() => expect(events()).toEqual(["party_left"]));
  expect(router.state.location.pathname).toBe("/");
  expect(profile.doc().parties[partyId]).toBeUndefined();
  expect(profile.doc().participantInParties[partyId]).toBeUndefined();
  expect(getHeads(party.doc())).toEqual(before[1]);
});

async function receiveDinner(party: Awaited<ReturnType<typeof setup>>["party"]) {
  const partyId = party.documentId;
  const createdAt = new Date();

  const dinner: Expense = {
    id: "dinner:chunk",
    name: "Dinner",
    paidAt: createdAt,
    paidBy: { bob: 9000 },
    shares: { alice: { type: "divide", value: 1 }, bob: { type: "divide", value: 1 } },
    photos: [],
    __hash: "dinner",
  };

  const chunk = repo.create<PartyExpenseChunk>({
    id: partyId,
    partyId,
    type: "expenseChunk",
    createdAt,
    expenses: [dinner],
    maxSize: 100,
  });

  const balances = repo.create<PartyExpenseChunkBalances>({
    id: partyId,
    partyId,
    type: "expenseChunkBalances",
    balances: calculateBalancesByParticipant([dinner], party.doc().participants),
  });

  await loadVisiblePartyExpenseChunks(repo, [chunk.documentId]);
  await documentCache.readAsync(repo, balances.documentId);
  await act(async () => {
    party.change((doc) => {
      doc.chunkRefs.push({ chunkId: chunk.documentId, balancesId: balances.documentId, createdAt });
    });
  });

  return { chunk, balances, dinner };
}

it("keeps sharing available when the first expense arrives and restores shortcuts after deletion", async () => {
  const PartyScreen = PartyRoute.options.component!;

  const { party } = await setup(
    true,
    undefined,
    () => <PartyScreen />,
    (id) => `/party/${id}?tab=expenses`,
  );

  const invite = () =>
    [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Invite friends"),
    );

  await vi.waitFor(() => expect(invite()).toBeDefined());
  await act(async () => invite()!.click());
  const copy = () => findButton("Copy party link");
  await vi.waitFor(() => expect(copy()).toBeDefined());
  const { chunk } = await receiveDinner(party);
  await vi.waitFor(() => expect(invite()).toBeUndefined());
  expect(copy()?.disabled).toBe(false);
  await act(async () => {
    chunk.change((doc) => {
      doc.expenses.splice(0, 1);
    });
  });
  await vi.waitFor(() => expect(invite()).toBeDefined());
});

it("shows the real participant’s balance before leaving the party while viewing as someone else", async () => {
  const PartyScreen = PartyRoute.options.component!;
  const { party } = await setup(true, undefined, () => <PartyScreen />);
  const { balances, dinner } = await receiveDinner(party);
  await select("Bob");
  await press("View as Bob (read-only)");
  const dialog = await openLeaveDialog();
  await vi.waitFor(() => expect(dialog.textContent).toContain("You still owe €45.00"));
  await act(async () => {
    balances.change((doc) => {
      doc.balances = calculateBalancesByParticipant(
        [{ ...dinner, paidBy: { alice: 5000 } }],
        party.doc().participants,
      );
    });
  });
  await vi.waitFor(() => expect(dialog.textContent).toContain("You’re still owed €25.00"));
});

it("requires identity confirmation when another device joins after a failed new-participant flush", async () => {
  const { profile, party, router } = await setup();
  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(profile.documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });

  const nameInput = await openAddSelf();

  await typeName(nameInput, "Dani");
  await joinParty();
  await vi.waitFor(() => expect(nameInput.disabled).toBe(false));

  // Another device joins as Alice while the failed join's provisional participant is still in memory.
  await act(async () => {
    profile.change((doc) => {
      doc.parties[party.documentId] = true;
      doc.participantInParties[party.documentId] = "alice";
    });
  });

  // Dismiss the add-self sheet: the screen should recognize Alice's synced membership
  // and render the perspective switcher instead of silently switching without confirmation.
  await act(async () =>
    document
      .querySelector('[role="dialog"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
  await vi.waitFor(() => expect(container.textContent).toContain("Switch perspective"));

  await select("Bob");
  await press("Switch my identity to Bob");
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
  expect(profile.doc().participantInParties[party.documentId]).toBe("alice");

  // Confirming switches to Bob and removes the abandoned provisional Dani participant.
  await act(async () => {
    const dialog = document.querySelector('[role="dialog"]')!;

    const confirmButton = [...dialog.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Switch identity to Bob"),
    );

    confirmButton!.click();
  });
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(profile.doc().participantInParties[party.documentId]).toBe("bob");
  expect(Object.keys(party.doc().participants).sort()).toEqual(["alice", "bob"]);
});

it("opens the party after selecting a viewed participant when /who was opened directly", async () => {
  const { party, router } = await setup(
    true,
    undefined,
    PerspectiveProbe,
    (partyId) => `/party/${partyId}/who`,
  );

  await select("Bob");
  await press("View as Bob (read-only)");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(container.textContent).toContain("Alice/Bob/false");
});

it("abandons a failed existing-participant join when another device syncs so switching starts fresh", async () => {
  const { profile, party, router, events } = await setup();

  await act(async () =>
    profile.change((doc) => {
      doc.phone = "+34612345678";
    }),
  );

  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(profile.documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });

  await select("Bob");
  await submit();
  await vi.waitFor(() => expect(party.doc().participants.bob?.phone).toBe("+34612345678"));

  // Another device joins as Alice while Bob's failed join is still pending.
  await act(async () => {
    profile.change((doc) => {
      doc.parties[party.documentId] = true;
      doc.participantInParties[party.documentId] = "alice";
    });
  });

  await vi.waitFor(() => expect(container.textContent).toContain("Switch perspective"));

  // Accepting the synced membership cleans up Bob's copied profile details before enabling actions.
  await vi.waitFor(() => expect(party.doc().participants.bob).toEqual({ id: "bob", name: "Bob" }));

  await select("Bob");
  await confirmSwitch();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(profile.doc().participantInParties[party.documentId]).toBe("bob");
  expect(party.doc().participants.bob).toEqual({ id: "bob", name: "Bob" });
  expect(events()).toEqual(["party_participant_switched"]);
});

it("removes a failed new-participant join when another device syncs before enabling read-only view", async () => {
  const { profile, party, router, events } = await setup(false, undefined, PerspectiveProbe);
  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(profile.documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });

  const nameInput = await openAddSelf();

  await typeName(nameInput, "Dani");
  await joinParty();
  await vi.waitFor(() => expect(nameInput.disabled).toBe(false));
  expect(Object.keys(party.doc().participants)).toHaveLength(3);

  await act(async () => {
    profile.change((doc) => {
      doc.parties[party.documentId] = true;
      doc.participantInParties[party.documentId] = "alice";
    });
  });

  await act(async () =>
    document
      .querySelector('[role="dialog"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
  await vi.waitFor(() => expect(container.textContent).toContain("Switch perspective"));
  await vi.waitFor(() =>
    expect(Object.keys(party.doc().participants).sort()).toEqual(["alice", "bob"]),
  );

  const beforeView = [getHeads(profile.doc()), getHeads(party.doc())];

  await select("Bob");
  await press("View as Bob (read-only)");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(container.textContent).toContain("Alice/Bob/false");
  expect(Object.keys(party.doc().participants).sort()).toEqual(["alice", "bob"]);
  expect(profile.doc().participantInParties[party.documentId]).toBe("alice");
  expect(profile.doc().username).toBe("");
  expect([getHeads(profile.doc()), getHeads(party.doc())]).toEqual(beforeView);
  expect(events()).toEqual([]);
});

it("keeps the synced member's copied details when both devices join as the same participant", async () => {
  const { profile, party, router, events } = await setup(false, undefined, PerspectiveProbe);

  await act(async () =>
    profile.change((doc) => {
      doc.phone = "+34612345678";
    }),
  );

  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(party.documentId)) {
      failOnce = false;
      throw new Error("Simulated party storage error");
    }

    await originalFlush(docIds);
  });

  await select("Bob");
  await submit();
  await vi.waitFor(() => expect(party.doc().participants.bob?.phone).toBe("+34612345678"));
  expect(profile.doc().participantInParties[party.documentId]).toBeUndefined();

  // Another device joins as Bob with the same profile details and syncs membership.
  await act(async () => {
    profile.change((doc) => {
      doc.parties[party.documentId] = true;
      doc.participantInParties[party.documentId] = "bob";
    });
  });

  await vi.waitFor(() => expect(container.textContent).toContain("Switch perspective"));

  // Wait for cleanup to retire the pending join and unlock switcher actions.
  await vi.waitFor(() => {
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

    expect(radios.length).toBeGreaterThan(0);
    expect(radios.every((radio) => !radio.disabled)).toBe(true);
  });

  expect(party.doc().participants.bob?.phone).toBe("+34612345678");

  await select("Alice");
  await press("View as Alice (read-only)");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/party/${party.documentId}`));
  expect(container.textContent).toContain("Bob/Alice/false");
  expect(party.doc().participants.bob?.phone).toBe("+34612345678");
  expect(events()).toEqual([]);
});

it("updates a kept-alive Balances screen when returning from /who and resetting", async () => {
  const party = repo.create<Party>({
    // SAFETY: The allocated document ID replaces the placeholder before rendering.
    id: "" as Party["id"],
    type: "party",
    name: "Trip",
    description: "",
    currency: "EUR",
    participants: {
      alice: { id: "alice", name: "Alice" },
      bob: { id: "bob", name: "Bob" },
    },
    chunkRefs: [],
  });

  party.change((doc) => {
    doc.id = party.documentId;
  });

  const dinner: Expense = {
    id: "dinner:chunk",
    name: "Dinner",
    paidAt: new Date(),
    paidBy: { alice: 9000, bob: 1000 },
    shares: { alice: { type: "divide", value: 1 }, bob: { type: "divide", value: 1 } },
    photos: [],
    __hash: "dinner",
  };

  const createdAt = new Date();

  const chunk = repo.create<PartyExpenseChunk>({
    id: party.documentId,
    partyId: party.documentId,
    type: "expenseChunk",
    createdAt,
    expenses: [dinner],
    maxSize: 100,
  });

  const balances = repo.create<PartyExpenseChunkBalances>({
    id: party.documentId,
    partyId: party.documentId,
    type: "expenseChunkBalances",
    balances: calculateBalancesByParticipant([dinner], party.doc().participants),
  });

  await loadVisiblePartyExpenseChunks(repo, [chunk.documentId]);
  await documentCache.readAsync(repo, balances.documentId);

  party.change((doc) => {
    doc.chunkRefs.push({ chunkId: chunk.documentId, balancesId: balances.documentId, createdAt });
  });

  const profile = await getPartyListHandle(repo);

  profile.change((doc) => {
    doc.parties[party.documentId] = true;
    doc.participantInParties[party.documentId] = "alice";
  });

  await documentCache.readAsync(repo, profile.documentId);
  await documentCache.readAsync(repo, party.documentId);

  let closeWho!: () => void;

  function BalancesScreen({ onOpenWho }: { onOpenWho: () => void }) {
    const panelRef = useRef<HTMLDivElement>(null);
    const { clearViewingParticipant } = useViewingParticipant();

    return (
      <section id="kept-alive-balances">
        <button type="button" onClick={onOpenWho}>
          Open switcher
        </button>
        <button type="button" onClick={clearViewingParticipant}>
          Reset view
        </button>
        <Balances panelRef={panelRef} sortedBy="name" onRefresh={() => Promise.resolve()} />
      </section>
    );
  }

  function createScreenRouter(initialPath: string, onOpenWho: () => void) {
    const rootRoute = createRootRouteWithContext<{ repo: Repo }>()({});

    const partyRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/party/$partyId",
      component: () => <BalancesScreen onOpenWho={onOpenWho} />,
    });

    const whoRouteOptions = {
      getParentRoute: () => rootRoute,
      id: "/party_/$partyId/who",
      path: "/party/$partyId/who",
      loader: WhoRoute.options.loader,
      component: WhoRoute.options.component,
    };

    const whoRoute = WhoRoute.update(whoRouteOptions);

    const router = createRouter({
      context: { repo },
      routeTree: rootRoute.addChildren([partyRoute, whoRoute]),
      history: createMemoryHistory({ initialEntries: [initialPath] }),
    });

    const originalNavigate = router.navigate.bind(router);

    vi.spyOn(router, "navigate").mockImplementation(async (options) => {
      if (initialPath.endsWith("/who")) {
        closeWho();

        return;
      }

      return originalNavigate(options);
    });

    return router;
  }

  let openWho!: () => void;

  const balancesRouter = createScreenRouter(`/party/${party.documentId}`, () => openWho());
  const whoRouter = createScreenRouter(`/party/${party.documentId}/who`, () => {});

  await balancesRouter.load();
  await whoRouter.load();

  function StackHarness() {
    const [isWhoOpen, setIsWhoOpen] = useState(false);

    openWho = () => setIsWhoOpen(true);
    closeWho = () => setIsWhoOpen(false);

    return (
      <ViewingAsProvider>
        <Activity mode={isWhoOpen ? "hidden" : "visible"}>
          <RouterProvider router={balancesRouter} />
        </Activity>
        {isWhoOpen ? <RouterProvider router={whoRouter} /> : null}
      </ViewingAsProvider>
    );
  }

  await act(async () =>
    root.render(
      <I18nProvider i18n={initializeI18n("en")}>
        <PwaUIProvider>
          <RepoContext value={repo}>
            <Suspense fallback="Loading">
              <StackHarness />
            </Suspense>
          </RepoContext>
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  const activeBalanceRow = () =>
    container.querySelector('#kept-alive-balances [aria-current="true"]')?.textContent;

  await vi.waitFor(() => expect(activeBalanceRow()).toContain("Alice"));

  await press("Open switcher");
  await vi.waitFor(() => expect(container.textContent).toContain("Switch perspective"));

  await select("Bob");
  await press("View as Bob (read-only)");

  await vi.waitFor(() => expect(activeBalanceRow()).toContain("Bob"));
  expect(container.querySelector("#kept-alive-balances")?.textContent).toContain("Balances");

  await press("Reset view");
  await vi.waitFor(() => expect(activeBalanceRow()).toContain("Alice"));
});

it("explains both sides of an archived balance until the debt is settled", async () => {
  function Notices() {
    return (
      <>
        <ArchiveBalanceNotice participant={{ id: "alice", name: "Alice" }} />
        <ArchiveBalanceNotice participant={{ id: "bob", name: "Bob" }} />
      </>
    );
  }

  const { party } = await setup(true, undefined, Notices, (id) => `/party/${id}`);
  const partyId = party.documentId;

  async function addPayment(fromId: string, toId: string, amount: number) {
    const createdAt = new Date();

    const expense: Expense = {
      id: `${fromId}:chunk`,
      name: "Payment",
      paidAt: createdAt,
      paidBy: { [fromId]: amount },
      shares: { [toId]: { type: "divide", value: 1 } },
      photos: [],
      __hash: fromId,
    };

    const chunk = repo.create<PartyExpenseChunk>({
      id: partyId,
      partyId,
      type: "expenseChunk",
      createdAt,
      expenses: [expense],
      maxSize: 100,
    });

    const balances = repo.create<PartyExpenseChunkBalances>({
      id: partyId,
      partyId,
      type: "expenseChunkBalances",
      balances: calculateBalancesByParticipant([expense], party.doc().participants),
    });

    await act(async () => {
      party.change((doc) => {
        doc.chunkRefs.push({
          chunkId: chunk.documentId,
          balancesId: balances.documentId,
          createdAt,
        });
      });
    });

    return balances;
  }

  await addPayment("alice", "bob", 1234);
  await vi.waitFor(() => expect(container.textContent).toMatch(/Bob still owes €12\.34/));
  expect(container.textContent).toMatch(/Alice is still owed €12\.34/);
  expect(container.textContent).toContain("Archiving keeps past expenses and debts.");
  expect(container.textContent).toContain("Choose Restore");
  expect(container.textContent).toContain("settle up in Balances");

  const repayment = await addPayment("bob", "alice", 1234);
  await vi.waitFor(() => expect(container.querySelector("output")).toBeNull());

  await act(async () => {
    documentCache.cache(undefined, repo, repayment.documentId);
  });
  expect(container.textContent).toContain("Archiving keeps past expenses and debts.");
  expect(container.textContent).not.toContain("€12.34");
});
