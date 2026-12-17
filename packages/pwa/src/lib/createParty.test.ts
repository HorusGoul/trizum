// @vitest-environment jsdom

import { Repo, type DocHandle } from "@automerge/automerge-repo";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import * as analytics from "#src/lib/analytics.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import { peerDeliveryOrders, retryWithPeerEdit } from "#src/lib/testing/persistence.ts";
import type { Party } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";
import { getPaymentMethods } from "#src/lib/paymentMethods.ts";
import { joinPartyAsNewParticipant } from "./joinParty.ts";
import {
  createPartyAndJoin,
  CreatePartyValidationError,
  type CreatePartyValues,
  type PendingPartyCreationRef,
} from "./createParty.ts";

let repo: Repo;
let storage: ReturnType<typeof createMemoryStorage>;

beforeEach(() => {
  initializeI18n("en");
  vi.restoreAllMocks();
  vi.spyOn(analytics, "trackEvent").mockImplementation(() => undefined);
  storage = createMemoryStorage();
  repo = new Repo({ storage, network: [] });
});

afterEach(async () => {
  await repo.shutdown();
});

function createPartyList(
  overrides: Partial<PartyList> = {},
  targetRepo = repo,
): DocHandle<PartyList> {
  // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder.
  const handle = targetRepo.create<PartyList>({
    id: "" as DocumentId,
    type: "partyList",
    username: "",
    phone: "",
    parties: {},
    participantInParties: {},
    ...overrides,
  });

  handle.change((doc) => {
    doc.id = handle.documentId;
  });

  return handle;
}

async function readParty(partyId: DocumentId) {
  const handle = await repo.find<Party>(partyId);

  return handle;
}

describe("createPartyAndJoin", () => {
  test("creates a party with only the creator from a fresh profile and joins it", async () => {
    const partyListHandle = createPartyList();

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "  Lisbon weekend ", symbol: "", currency: "EUR", creatorName: "Ana" },
    });

    const partyHandle = await readParty(result.partyId);
    const party = partyHandle.doc();
    const partyList = partyListHandle.doc();

    expect(Object.keys(result).sort()).toEqual(["creatorParticipantId", "partyId"]);
    expect(party.symbol).toBe("🏝️");
    expect(party.id).toBe(result.partyId);
    expect(party.name).toBe("Lisbon weekend");
    expect(party.description).toBe("");
    expect(party.currency).toBe("EUR");
    expect(party.participants).toEqual({
      [result.creatorParticipantId]: { id: result.creatorParticipantId, name: "Ana" },
    });
    expect(partyList.parties[result.partyId]).toBe(true);
    expect(partyList.participantInParties[result.partyId]).toBe(result.creatorParticipantId);
    expect(partyList.lastUsedAt?.[result.partyId]).toEqual(expect.any(Number));
    // The blank profile takes the creator's name, so the next party starts with it.
    expect(partyList.username).toBe("Ana");
  });

  test.each([
    ["missing", undefined],
    ["blank", "   "],
  ])(
    "rejects a %s creator name when the profile has none, without writing anything",
    async (_case, creatorName) => {
      const partyListHandle = createPartyList();
      const handlesBefore = Object.keys(repo.handles).length;

      const creation = createPartyAndJoin({
        repo,
        partyListHandle,
        values: { name: "Trip", currency: "EUR", creatorName },
      });

      await expect(creation).rejects.toThrow(CreatePartyValidationError);
      await expect(creation).rejects.toMatchObject({ field: "creatorName" });
      expect(Object.keys(repo.handles)).toHaveLength(handlesBefore);
      expect(partyListHandle.doc().parties).toEqual({});
      expect(partyListHandle.doc().username).toBe("");
      expect(analytics.trackEvent).not.toHaveBeenCalled();
    },
  );

  test("saves the typed creator name to a blank profile", async () => {
    const partyListHandle = createPartyList({ paymentMethods: {} });

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Dinner", currency: "USD", creatorName: " Alice " },
    });

    expect(partyListHandle.doc().username).toBe("Alice");
    expect(
      (await readParty(result.partyId)).doc().participants[result.creatorParticipantId],
    ).toEqual({ id: result.creatorParticipantId, name: "Alice", paymentMethods: {} });
  });

  test("keeps an existing profile name and uses it when the creator name is blank", async () => {
    const partyListHandle = createPartyList({ username: "Bob" });

    const typed = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Flat", currency: "EUR", creatorName: "Robert" },
    });

    expect(partyListHandle.doc().username).toBe("Bob");
    expect(
      (await readParty(typed.partyId)).doc().participants[typed.creatorParticipantId]?.name,
    ).toBe("Robert");

    const blank = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Flat 2", currency: "EUR", creatorName: "   " },
    });

    expect(
      (await readParty(blank.partyId)).doc().participants[blank.creatorParticipantId]?.name,
    ).toBe("Bob");
  });

  test("copies populated profile details from the party list document and allows later edits", async () => {
    const partyListHandle = createPartyList({
      username: "Alice",
      phone: "+34612345678",
      paymentMethods: { bizum: "+34612345678", paypal: "alice@example.com" },
      // SAFETY: Tests use a syntactically opaque media ID; no media document is read.
      avatarId: "avatar-document" as DocumentId,
      archivedParties: {},
      lastUsedAt: {},
    });

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: {
        name: "Trip",
        symbol: "🚗",
        description: "  Road trip to Porto ",
        currency: "EUR",
        otherParticipants: [{ name: "Bob" }, { name: "  " }, { id: "carol-id", name: "Carol" }],
        pendingParticipantName: "Dan, Eve , ",
      },
    });

    const partyHandle = await readParty(result.partyId);
    const party = partyHandle.doc();
    const creator = party.participants[result.creatorParticipantId];

    expect(Object.keys(party.participants)).toHaveLength(5);
    expect(party.symbol).toBe("🚗");
    expect(party.description).toBe("Road trip to Porto");
    expect(creator).toEqual({
      id: result.creatorParticipantId,
      name: "Alice",
      phone: "+34612345678",
      paymentMethods: { bizum: "+34612345678", paypal: "alice@example.com" },
      avatarId: "avatar-document",
    });
    expect(party.participants["carol-id"]).toEqual({ id: "carol-id", name: "Carol" });
    expect(
      Object.values(party.participants)
        .map((participant) => participant.name)
        .sort(),
    ).toEqual(["Alice", "Bob", "Carol", "Dan", "Eve"]);

    // Both documents stay editable, including the copied nested map.
    partyHandle.change((doc) => {
      const participant = doc.participants[result.creatorParticipantId]!;
      participant.name = "Alice B.";
      participant.paymentMethods!.venmo = "alice";
      delete participant.paymentMethods!.paypal;
    });
    partyListHandle.change((list) => {
      list.paymentMethods!.revolut = "@alice";
      list.username = "Alice B.";
    });

    expect(partyHandle.doc().participants[result.creatorParticipantId]).toMatchObject({
      name: "Alice B.",
      paymentMethods: { bizum: "+34612345678", venmo: "alice" },
    });
    expect(partyListHandle.doc().paymentMethods).toEqual({
      bizum: "+34612345678",
      paypal: "alice@example.com",
      revolut: "@alice",
    });
    expect(partyListHandle.doc().participantInParties[result.partyId]).toBe(
      result.creatorParticipantId,
    );
  });

  test("omits empty profile details instead of writing empty or undefined values", async () => {
    const partyListHandle = createPartyList({ avatarId: null });

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Dinner", currency: "EUR", creatorName: "Ana" },
    });

    const creator = (await readParty(result.partyId)).doc().participants[
      result.creatorParticipantId
    ];

    expect(creator).toEqual({ id: result.creatorParticipantId, name: "Ana" });
    expect(Object.keys(creator ?? {})).toEqual(["id", "name"]);
  });

  test("creates the membership maps missing from older profiles", async () => {
    const partyListHandle = createPartyList();

    partyListHandle.change((list) => {
      // SAFETY: Older profiles may lack these optional or required-by-type maps.
      delete (list as Partial<PartyList>).participantInParties;
    });

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Old profile", currency: "GBP", creatorName: "Ana" },
    });

    expect(partyListHandle.doc().participantInParties).toEqual({
      [result.partyId]: result.creatorParticipantId,
    });
    expect(partyListHandle.doc().lastUsedAt?.[result.partyId]).toEqual(expect.any(Number));
  });

  test("rejects a blank name without creating anything", async () => {
    const partyListHandle = createPartyList();

    await expect(
      createPartyAndJoin({ repo, partyListHandle, values: { name: "   ", currency: "EUR" } }),
    ).rejects.toThrow(CreatePartyValidationError);
    expect(partyListHandle.doc().parties).toEqual({});
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });

  test("falls back to the default symbol for an invalid one", async () => {
    const partyListHandle = createPartyList();

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Party", symbol: "ab", currency: "EUR", creatorName: "Ana" },
    });

    expect((await readParty(result.partyId)).doc().symbol).toBe("🏝️");
  });

  test("keeps an explicitly emptied payment methods map so the phone is not offered for Bizum", async () => {
    const partyListHandle = createPartyList({
      username: "Ana",
      phone: "+34612345678",
      paymentMethods: {},
    });

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Dinner", currency: "EUR" },
    });

    const partyHandle = await readParty(result.partyId);
    const creator = partyHandle.doc().participants[result.creatorParticipantId]!;

    expect(creator).toEqual({
      id: result.creatorParticipantId,
      name: "Ana",
      phone: "+34612345678",
      paymentMethods: {},
    });
    expect(getPaymentMethods(creator)).toEqual({});

    // The copy is detached: editing either document leaves the other unchanged.
    partyHandle.change((doc) => {
      doc.participants[result.creatorParticipantId]!.paymentMethods!.paypal = "ana@example.com";
    });
    partyListHandle.change((list) => {
      list.paymentMethods!.bizum = "+34600000000";
    });

    expect(partyHandle.doc().participants[result.creatorParticipantId]?.paymentMethods).toEqual({
      paypal: "ana@example.com",
    });
    expect(partyListHandle.doc().paymentMethods).toEqual({ bizum: "+34600000000" });
  });

  test("stores the party and the profile before announcing the party", async () => {
    const partyListHandle = createPartyList();
    await repo.flush([partyListHandle.documentId]);
    storage.savedDocumentIds.length = 0;

    vi.mocked(analytics.trackEvent).mockImplementation(() => {
      // By the time the party is announced, both documents have reached storage, party first.
      expect(storage.savedDocumentIds).toContain(partyListHandle.documentId);
    });

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: {
        name: "Durable trip",
        currency: "EUR",
        creatorName: "Ana",
        otherParticipants: [{ name: "Ben" }],
      },
    });

    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_created");

    const partySavedAt = storage.savedDocumentIds.indexOf(result.partyId);
    const listSavedAt = storage.savedDocumentIds.indexOf(partyListHandle.documentId);

    expect(partySavedAt).toBeGreaterThanOrEqual(0);
    expect(listSavedAt).toBeGreaterThan(partySavedAt);

    // Snapshot storage BEFORE shutdown so `repo.shutdown()` cannot flush anything missed.
    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const party = (await repo.find<Party>(result.partyId)).doc();
    const partyList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(party).toMatchObject({ id: result.partyId, name: "Durable trip", currency: "EUR" });
    expect(
      Object.values(party.participants)
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["Ana", "Ben"]);
    expect(partyList.parties[result.partyId]).toBe(true);
    expect(partyList.participantInParties[result.partyId]).toBe(result.creatorParticipantId);
    expect(partyList.username).toBe("Ana");
  });

  test("reuses the flushed party when retrying after a failed profile flush", async () => {
    const partyListHandle = createPartyList();
    const pendingCreationRef: PendingPartyCreationRef = { current: null };
    const originalFlush = repo.flush.bind(repo);
    let failOnce = true;

    const flushSpy = vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
      if (failOnce && docIds?.includes(partyListHandle.documentId)) {
        failOnce = false;
        throw new Error("Simulated storage error");
      }

      await originalFlush(docIds);
    });

    await expect(
      createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values: { name: "Retry trip", currency: "EUR", creatorName: "Ana" },
      }),
    ).rejects.toThrow("Simulated storage error");

    const firstPartyId = pendingCreationRef.current?.handle.documentId;

    expect(firstPartyId).toBeTruthy();
    expect(analytics.trackEvent).not.toHaveBeenCalled();

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      pendingCreationRef,
      values: { name: "Retry trip", currency: "EUR", creatorName: "Ana" },
    });

    flushSpy.mockRestore();

    expect(result.partyId).toBe(firstPartyId);
    expect(pendingCreationRef.current).toBeNull();
    expect(Object.keys(partyListHandle.doc().parties)).toEqual([firstPartyId]);
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_created");
  });

  test("creates a party for a legacy profile without a username", async () => {
    function createLegacyPartyList() {
      const handle = createPartyList();

      handle.change((list) => {
        // SAFETY: Profiles created before usernames existed lack this field.
        delete (list as Partial<PartyList>).username;
      });

      return handle;
    }

    const partyListHandle = createLegacyPartyList();

    const result = await createPartyAndJoin({
      repo,
      partyListHandle,
      values: { name: "Legacy", currency: "EUR", creatorName: "Ana" },
    });

    expect(
      (await readParty(result.partyId)).doc().participants[result.creatorParticipantId]?.name,
    ).toBe("Ana");
    expect(partyListHandle.doc().username).toBe("Ana");

    await expect(
      createPartyAndJoin({
        repo,
        partyListHandle: createLegacyPartyList(),
        values: { name: "Legacy without a name", currency: "EUR" },
      }),
    ).rejects.toMatchObject({ field: "creatorName" });
  });

  describe("retrying after a failed flush", () => {
    function countParties() {
      const handles: DocHandle<{ type?: string }>[] = Object.values(repo.handles);

      return handles.filter((handle) => handle.doc().type === "party").length;
    }

    /** Makes the first flush of a document other than the profile (the party) fail once. */
    function failFirstPartyFlush(partyListHandle: DocHandle<PartyList>) {
      const originalFlush = repo.flush.bind(repo);
      let failOnce = true;

      return vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
        if (failOnce && docIds && !docIds.includes(partyListHandle.documentId)) {
          failOnce = false;
          throw new Error("Simulated party flush error");
        }

        await originalFlush(docIds);
      });
    }

    test("reuses the party created by an attempt whose party flush failed", async () => {
      const partyListHandle = createPartyList();
      const pendingCreationRef: PendingPartyCreationRef = { current: null };
      const flushSpy = failFirstPartyFlush(partyListHandle);
      const values: CreatePartyValues = { name: "Retry trip", currency: "EUR", creatorName: "Ana" };

      await expect(
        createPartyAndJoin({ repo, partyListHandle, pendingCreationRef, values }),
      ).rejects.toThrow("Simulated party flush error");

      const firstPartyId = pendingCreationRef.current?.handle.documentId;

      expect(firstPartyId).toBeTruthy();
      expect(partyListHandle.doc().parties).toEqual({});
      expect(analytics.trackEvent).not.toHaveBeenCalled();

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values,
      });

      flushSpy.mockRestore();

      expect(result.partyId).toBe(firstPartyId);
      expect(countParties()).toBe(1);
      expect(Object.keys(partyListHandle.doc().parties)).toEqual([firstPartyId]);
      expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_created");

      const persisted = storage.snapshot();

      await repo.shutdown();
      repo = new Repo({ storage: persisted, network: [] });

      expect((await repo.find<Party>(result.partyId)).doc().name).toBe("Retry trip");
    });

    test.each(["party", "profile"] as const)(
      "applies edits made after a failed %s flush to the same party",
      async (failedDocument) => {
        const partyListHandle = createPartyList();
        const pendingCreationRef: PendingPartyCreationRef = { current: null };
        const originalFlush = repo.flush.bind(repo);
        let failOnce = true;

        const flushSpy = vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
          const isProfile = docIds?.includes(partyListHandle.documentId) ?? false;

          if (failOnce && isProfile === (failedDocument === "profile")) {
            failOnce = false;
            throw new Error("Simulated storage error");
          }

          await originalFlush(docIds);
        });

        await expect(
          createPartyAndJoin({
            repo,
            partyListHandle,
            pendingCreationRef,
            values: {
              name: "Draft",
              symbol: "🚗",
              currency: "EUR",
              creatorName: "Ana",
              otherParticipants: [
                { id: "ben-id", name: "Ben" },
                { id: "cleo-id", name: "Cleo" },
              ],
              pendingParticipantName: "Dan",
            },
          }),
        ).rejects.toThrow("Simulated storage error");

        const result = await createPartyAndJoin({
          repo,
          partyListHandle,
          pendingCreationRef,
          values: {
            name: "Final name",
            symbol: "🎉",
            description: "Edited after the failure",
            currency: "GBP",
            creatorName: "Anabel",
            otherParticipants: [
              { id: "ben-id", name: "Benjamin" },
              { id: "eve-id", name: "Eve" },
            ],
            pendingParticipantName: "Finn",
          },
        });

        flushSpy.mockRestore();

        expect(countParties()).toBe(1);
        expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_created");

        const persisted = storage.snapshot();

        await repo.shutdown();
        repo = new Repo({ storage: persisted, network: [] });

        const party = (await repo.find<Party>(result.partyId)).doc();
        const partyList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

        expect(party).toMatchObject({
          name: "Final name",
          symbol: "🎉",
          description: "Edited after the failure",
          currency: "GBP",
        });
        expect(party.participants[result.creatorParticipantId]?.name).toBe("Anabel");
        expect(party.participants["ben-id"]).toEqual({ id: "ben-id", name: "Benjamin" });
        expect(party.participants["eve-id"]).toEqual({ id: "eve-id", name: "Eve" });
        expect(party.participants["cleo-id"]).toBeUndefined();
        expect(
          Object.values(party.participants)
            .map(({ name }) => name)
            .sort(),
        ).toEqual(["Anabel", "Benjamin", "Eve", "Finn"]);
        expect(Object.keys(partyList.parties)).toEqual([result.partyId]);
        expect(partyList.participantInParties[result.partyId]).toBe(result.creatorParticipantId);
        expect(partyList.username).toBe("Anabel");
      },
    );

    /** Makes the first profile flush fail once. */
    function failFirstProfileFlush(partyListHandle: DocHandle<PartyList>) {
      const originalFlush = repo.flush.bind(repo);
      let failOnce = true;

      return vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
        if (failOnce && docIds?.includes(partyListHandle.documentId)) {
          failOnce = false;
          throw new Error("Simulated profile flush error");
        }

        await originalFlush(docIds);
      });
    }

    test.for(peerDeliveryOrders)(
      "keeps an invitee who syncs %s the creation retry",
      async (delivery, { onTestFinished }) => {
        const partyListHandle = createPartyList();
        const pendingCreationRef: PendingPartyCreationRef = { current: null };
        const flushSpy = failFirstProfileFlush(partyListHandle);

        await expect(
          createPartyAndJoin({
            repo,
            partyListHandle,
            pendingCreationRef,
            values: {
              name: "Trip",
              currency: "EUR",
              creatorName: "Ana",
              otherParticipants: [
                { id: "ben-id", name: "Ben" },
                { id: "cleo-id", name: "Cleo" },
              ],
            },
          }),
        ).rejects.toThrow("Simulated profile flush error");

        flushSpy.mockRestore();

        const {
          result,
          peerResult: { participantId: inviteeId },
          merged: party,
          reopened,
        } = await retryWithPeerEdit({
          storage,
          onTestFinished,
          party: pendingCreationRef.current!.handle,
          delivery,
          edit: (peer, peerParty) =>
            joinPartyAsNewParticipant({
              repo: peer,
              partyHandle: peerParty,
              partyListHandle: createPartyList({}, peer),
              name: "Iris",
            }),
          retry: () =>
            createPartyAndJoin({
              repo,
              partyListHandle,
              pendingCreationRef,
              values: {
                name: "Trip",
                currency: "EUR",
                creatorName: "Ana",
                // Cleo was removed from the form before retrying.
                otherParticipants: [{ id: "ben-id", name: "Ben" }],
              },
            }),
        });

        const profile = (await reopened.find<PartyList>(partyListHandle.documentId)).doc();
        expect(profile.participantInParties[result.partyId]).toBe(result.creatorParticipantId);
        expect(party.participants[inviteeId]).toEqual({ id: inviteeId, name: "Iris" });
        expect(party.participants["ben-id"]).toEqual({ id: "ben-id", name: "Ben" });
        expect(party.participants["cleo-id"]).toBeUndefined();
        expect(Object.keys(party.participants).sort()).toEqual(
          [result.creatorParticipantId, "ben-id", inviteeId].sort(),
        );
      },
    );

    test("keeps the IDs of people added without one when retrying", async () => {
      const partyListHandle = createPartyList();
      const pendingCreationRef: PendingPartyCreationRef = { current: null };
      const flushSpy = failFirstProfileFlush(partyListHandle);

      const values: CreatePartyValues = {
        name: "Trip",
        currency: "EUR",
        creatorName: "Ana",
        otherParticipants: [{ name: "Ben" }, { name: "Ben" }],
        pendingParticipantName: "Cleo",
      };

      await expect(
        createPartyAndJoin({ repo, partyListHandle, pendingCreationRef, values }),
      ).rejects.toThrow("Simulated profile flush error");

      const { handle, creatorParticipantId } = pendingCreationRef.current!;

      const firstIds = Object.keys(handle.doc().participants)
        .filter((id) => id !== creatorParticipantId)
        .sort();

      expect(firstIds).toHaveLength(3);

      // An invitee may already have joined as Cleo through the stored party's invite link.
      const cleoId = firstIds.find((id) => handle.doc().participants[id]?.name === "Cleo")!;

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values,
      });

      flushSpy.mockRestore();

      const persisted = storage.snapshot();

      await repo.shutdown();
      repo = new Repo({ storage: persisted, network: [] });

      const party = (await repo.find<Party>(result.partyId)).doc();

      expect(
        Object.keys(party.participants)
          .filter((id) => id !== result.creatorParticipantId)
          .sort(),
      ).toEqual(firstIds);
      expect(party.participants[cleoId]).toEqual({ id: cleoId, name: "Cleo" });
    });

    test("never takes over an invitee's ID listed in the form", async () => {
      const partyListHandle = createPartyList();
      const pendingCreationRef: PendingPartyCreationRef = { current: null };
      const flushSpy = failFirstProfileFlush(partyListHandle);

      await expect(
        createPartyAndJoin({
          repo,
          partyListHandle,
          pendingCreationRef,
          values: { name: "Trip", currency: "EUR", creatorName: "Ana" },
        }),
      ).rejects.toThrow("Simulated profile flush error");

      pendingCreationRef.current!.handle.change((doc) => {
        doc.participants["same-id"] = { id: "same-id", name: "Iris" };
      });

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values: {
          name: "Trip",
          currency: "EUR",
          creatorName: "Ana",
          otherParticipants: [{ id: "same-id", name: "Ben" }],
        },
      });

      flushSpy.mockRestore();

      const party = (await repo.find<Party>(result.partyId)).doc();

      expect(party.participants["same-id"]).toEqual({ id: "same-id", name: "Iris" });
      expect(
        Object.values(party.participants)
          .map(({ name }) => name)
          .sort(),
      ).toEqual(["Ana", "Ben", "Iris"]);
    });

    test("rejects a creator name cleared before retrying instead of reusing the unsaved one", async () => {
      const partyListHandle = createPartyList();
      const pendingCreationRef: PendingPartyCreationRef = { current: null };
      const flushSpy = failFirstProfileFlush(partyListHandle);

      await expect(
        createPartyAndJoin({
          repo,
          partyListHandle,
          pendingCreationRef,
          values: { name: "Trip", currency: "EUR", creatorName: "Ana" },
        }),
      ).rejects.toThrow("Simulated profile flush error");

      // The failed attempt wrote "Ana" to the profile in memory.
      expect(partyListHandle.doc().username).toBe("Ana");

      const pending = pendingCreationRef.current;

      // That name came from this form, not from the profile, so it is no fallback.
      await expect(
        createPartyAndJoin({
          repo,
          partyListHandle,
          pendingCreationRef,
          values: { name: "Trip", currency: "EUR", creatorName: "  " },
        }),
      ).rejects.toMatchObject({ field: "creatorName" });

      expect(pendingCreationRef.current).toBe(pending);

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values: { name: "Trip", currency: "EUR", creatorName: "Bea" },
      });

      flushSpy.mockRestore();

      const persisted = storage.snapshot();

      await repo.shutdown();
      repo = new Repo({ storage: persisted, network: [] });

      const party = (await repo.find<Party>(result.partyId)).doc();
      const partyList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

      expect(result.partyId).toBe(pending?.handle.documentId);
      expect(party.participants[result.creatorParticipantId]?.name).toBe("Bea");
      expect(partyList.username).toBe("Bea");
    });

    test("rejects invalid edits on retry without losing the pending party", async () => {
      const partyListHandle = createPartyList();
      const pendingCreationRef: PendingPartyCreationRef = { current: null };
      const flushSpy = failFirstPartyFlush(partyListHandle);

      await expect(
        createPartyAndJoin({
          repo,
          partyListHandle,
          pendingCreationRef,
          values: { name: "Trip", currency: "EUR", creatorName: "Ana" },
        }),
      ).rejects.toThrow("Simulated party flush error");

      const pending = pendingCreationRef.current;

      await expect(
        createPartyAndJoin({
          repo,
          partyListHandle,
          pendingCreationRef,
          values: { name: "  ", currency: "EUR", creatorName: "Ana" },
        }),
      ).rejects.toThrow(CreatePartyValidationError);

      expect(pendingCreationRef.current).toBe(pending);

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values: { name: "Trip", currency: "EUR", creatorName: "Ana" },
      });

      flushSpy.mockRestore();

      expect(result.partyId).toBe(pending?.handle.documentId);
      expect(countParties()).toBe(1);
    });
  });

  describe("participant names", () => {
    const fiftyLetters = "a".repeat(50);
    // 25 two-unit emoji fill exactly 50 UTF-16 code units; one more goes over.
    const twentyFiveEmoji = "😀".repeat(25);

    test("keeps names up to 50 characters whole, emoji included", async () => {
      const partyListHandle = createPartyList();

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        values: {
          name: "Long names",
          currency: "EUR",
          creatorName: fiftyLetters,
          otherParticipants: [{ name: twentyFiveEmoji }],
        },
      });

      const names = Object.values((await readParty(result.partyId)).doc().participants).map(
        ({ name }) => name,
      );

      expect(names.sort()).toEqual([fiftyLetters, twentyFiveEmoji].sort());
    });

    test.each<[string, Partial<CreatePartyValues>, string]>([
      ["creator name", { creatorName: `${fiftyLetters}b` }, "creatorName"],
      ["added person", { otherParticipants: [{ name: `${twentyFiveEmoji}😀` }] }, "participants"],
      ["pending name", { pendingParticipantName: `Ben, ${"c".repeat(51)}` }, "participants"],
    ])(
      "rejects a too-long %s without truncating or writing anything",
      async (_case, values, field) => {
        const partyListHandle = createPartyList();
        const partiesBefore = Object.keys(repo.handles).length;

        const creation = createPartyAndJoin({
          repo,
          partyListHandle,
          values: { name: "Too long", currency: "EUR", creatorName: "Ana", ...values },
        });

        await expect(creation).rejects.toThrow(CreatePartyValidationError);
        await expect(creation).rejects.toMatchObject({ field });
        expect(Object.keys(repo.handles)).toHaveLength(partiesBefore);
        expect(partyListHandle.doc().parties).toEqual({});
        expect(partyListHandle.doc().username).toBe("");
        expect(analytics.trackEvent).not.toHaveBeenCalled();
      },
    );

    test("never falls back to a profile name too long to be a participant", async () => {
      const partyListHandle = createPartyList({ username: "x".repeat(60) });

      await expect(
        createPartyAndJoin({
          repo,
          partyListHandle,
          values: { name: "Old profile", currency: "EUR" },
        }),
      ).rejects.toMatchObject({ field: "creatorName" });

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        values: { name: "Old profile", currency: "EUR", creatorName: "Xavi" },
      });

      expect(
        (await readParty(result.partyId)).doc().participants[result.creatorParticipantId]?.name,
      ).toBe("Xavi");
      // A profile name is never replaced, even one too long to use here.
      expect(partyListHandle.doc().username).toBe("x".repeat(60));
    });
  });
});
