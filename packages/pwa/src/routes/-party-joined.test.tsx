import { PwaUIProvider } from "#src/components/PwaUIProvider.js";
// @vitest-environment jsdom

import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@lingui/react";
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
import { initializeI18n } from "#src/lib/i18n.ts";
import { trackDomTimers } from "#src/lib/testing/trackDomTimers.ts";
import { bindAnalytics, initializeAnalytics } from "#src/lib/analytics.ts";
import { getPartyListHandle } from "#src/models/partyList.ts";
import type { Party } from "#src/models/party.ts";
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

async function setup(joined = false, loader?: () => Promise<void>) {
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

  const partyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/party/$partyId",
    loader,
  });

  const router = createRouter({
    context: { repo },
    routeTree: rootRoute.addChildren([whoRoute, partyRoute]),
    history: createMemoryHistory({
      initialEntries: [
        `/party/${party.documentId}/who?redirectTo=${encodeURIComponent(`/party/${party.documentId}`)}`,
      ],
    }),
  });

  await router.load();
  await act(async () =>
    root.render(
      <I18nProvider i18n={initializeI18n("en")}>
        <PwaUIProvider>
          <RepoContext value={repo}>
            <Suspense fallback="Loading">
              <RouterProvider router={router} />
            </Suspense>
          </RepoContext>
        </PwaUIProvider>
      </I18nProvider>,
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

it("counts a join once and does not count revisiting or switching as another join", async () => {
  const { party, router, events } = await setup();
  await select("Alice");
  await submit();
  await vi.waitFor(() => expect(events()).toEqual(["party_joined"]));
  await act(async () => {
    await router.navigate({ href: `/party/${party.documentId}/who` });
  });
  await select("Bob");
  await submit();
  await vi.waitFor(() => expect(events()).toEqual(["party_joined", "party_participant_switched"]));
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
  await submit();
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
  await submit();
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
