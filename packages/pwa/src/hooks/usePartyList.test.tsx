// @vitest-environment jsdom

import { Repo } from "@automerge/automerge-repo";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { RepoContext } from "#src/lib/automerge/RepoContext.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { hasLocalPartyListData } from "#src/lib/cloudSyncRouteState.ts";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import { openSnapshot } from "#src/lib/testing/persistence.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { getPartyListHandle } from "#src/models/partyList.ts";
import type { Party } from "#src/models/party.ts";
import { usePartyList } from "./usePartyList.ts";

let repo: Repo;
let storage: ReturnType<typeof createMemoryStorage>;

beforeEach(() => {
  localStorage.clear();
  storage = createMemoryStorage();
  repo = new Repo({ storage, network: [] });
  initializeI18n("en");
  // SAFETY: React uses this optional test-only flag to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  documentCache.evictAll();
  await repo.shutdown();
});

it("syncs saved methods and removals to existing groups without changing other participants", async ({
  onTestFinished,
}) => {
  const profile = await getPartyListHandle(repo);

  const party = repo.create<Party>({
    // SAFETY: The repo-allocated ID replaces this placeholder before use.
    id: "" as Party["id"],
    type: "party",
    name: "Trip",
    description: "",
    currency: "EUR",
    chunkRefs: [],
    participants: {
      alice: { id: "alice", name: "Alice" },
      bob: { id: "bob", name: "Bob", paymentMethods: { venmo: "bob" } },
    },
  });

  party.change((doc) => {
    doc.id = party.documentId;
  });
  profile.change((doc) => {
    doc.parties[party.documentId] = true;
    doc.participantInParties[party.documentId] = "alice";
  });
  await documentCache.readAsync(repo, profile.documentId);
  await documentCache.readAsync(repo, party.documentId);

  let settings!: ReturnType<typeof usePartyList>;

  function Harness() {
    settings = usePartyList();

    return null;
  }

  const root = createRoot(document.createElement("div"));

  try {
    await act(async () =>
      root.render(
        <RepoContext value={repo}>
          <Suspense>
            <Harness />
          </Suspense>
        </RepoContext>,
      ),
    );

    const values = {
      username: "Alice",
      phone: "+34612345678",
      avatarId: null,
      locale: "en" as const,
      openLastPartyOnLaunch: false,
      hue: 250,
    };

    const methods = {
      bizum: values.phone,
      paypal: "https://paypal.me/Alice123",
      "cash-app": "https://cash.app/$Alice123",
    };

    await act(async () => settings.updateSettings({ ...values, paymentMethods: methods }));
    expect(profile.doc().paymentMethods).toEqual(methods);
    await vi.waitFor(() => expect(party.doc().participants.alice?.paymentMethods).toEqual(methods));
    expect(party.doc().participants.bob?.paymentMethods).toEqual({ venmo: "bob" });

    party.change((doc) => {
      doc.participants.alice!.paymentMethods = { venmo: "trip" };
    });
    await act(async () =>
      settings.updateSettings({ username: "Alicia", avatarId: party.documentId }),
    );
    await vi.waitFor(() => expect(party.doc().participants.alice?.avatarId).toBe(party.documentId));
    await act(async () => settings.updateSettings({ hue: 180 }));
    await act(async () => settings.savePreference({ locale: undefined }));
    await act(async () => settings.savePreference({ openLastPartyOnLaunch: true }));
    const reopened = openSnapshot(storage, onTestFinished);
    const saved = (await reopened.find(profile.documentId)).doc();
    expect(saved).toMatchObject({ openLastPartyOnLaunch: true, paymentMethods: methods });
    expect(saved).not.toHaveProperty("locale");
    expect(profile.doc()).toMatchObject({
      username: "Alicia",
      hue: 180,
      openLastPartyOnLaunch: true,
      paymentMethods: methods,
    });
    expect(profile.doc().locale).toBeUndefined();
    expect(party.doc().participants.alice).toMatchObject({
      name: "Alice",
      paymentMethods: { venmo: "trip" },
    });

    await act(async () => settings.updateSettings({ phone: "", paymentMethods: {} }));
    await vi.waitFor(() => expect(party.doc().participants.alice?.paymentMethods).toEqual({}));
    expect(party.doc().participants.alice?.phone).toBe("");
    expect(profile.doc().paymentMethods).toEqual({});
  } finally {
    await act(async () => root.unmount());
  }
});

it("treats payment details as local data when choosing a cloud profile", async () => {
  const profile = await getPartyListHandle(repo);
  expect(hasLocalPartyListData(profile.doc())).toBe(false);
  profile.change((doc) => {
    doc.paymentMethods = { revolut: "alice" };
  });
  expect(hasLocalPartyListData(profile.doc())).toBe(true);
});
