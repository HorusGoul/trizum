// @vitest-environment jsdom

import { Repo, type DocHandle } from "@automerge/automerge-repo";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import * as analytics from "#src/lib/analytics.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import type { Party } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";
import { getPaymentMethods } from "#src/lib/paymentMethods.ts";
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

function createPartyList(overrides: Partial<PartyList> = {}): DocHandle<PartyList> {
  // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder.
  const handle = repo.create<PartyList>({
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
      values: { name: "  Lisbon weekend ", symbol: "", currency: "EUR" },
    });

    const partyHandle = await readParty(result.partyId);
    const party = partyHandle.doc();
    const partyList = partyListHandle.doc();

    expect(result).toMatchObject({
      partyName: "Lisbon weekend",
      symbol: "🏝️",
      participantCount: 1,
    });
    expect(party.id).toBe(result.partyId);
    expect(party.name).toBe("Lisbon weekend");
    expect(party.description).toBe("");
    expect(party.currency).toBe("EUR");
    expect(party.participants).toEqual({
      [result.creatorParticipantId]: { id: result.creatorParticipantId, name: "Me" },
    });
    expect(partyList.parties[result.partyId]).toBe(true);
    expect(partyList.participantInParties[result.partyId]).toBe(result.creatorParticipantId);
    expect(partyList.lastUsedAt?.[result.partyId]).toEqual(expect.any(Number));
    // The fallback name is not the user's name, so the profile stays blank.
    expect(partyList.username).toBe("");
  });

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

    expect(result.participantCount).toBe(5);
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
      values: { name: "Old profile", currency: "GBP" },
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
      values: { name: "Party", symbol: "ab", currency: "EUR" },
    });

    expect(result.symbol).toBe("🏝️");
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

    const firstPartyId = pendingCreationRef.current?.result.partyId;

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
          values: { name: "Too long", currency: "EUR", ...values },
        });

        await expect(creation).rejects.toThrow(CreatePartyValidationError);
        await expect(creation).rejects.toMatchObject({ field });
        expect(Object.keys(repo.handles)).toHaveLength(partiesBefore);
        expect(partyListHandle.doc().parties).toEqual({});
        expect(partyListHandle.doc().username).toBe("");
        expect(analytics.trackEvent).not.toHaveBeenCalled();
      },
    );

    test("ignores a profile name too long to be a participant", async () => {
      const partyListHandle = createPartyList({ username: "x".repeat(60) });

      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        values: { name: "Old profile", currency: "EUR" },
      });

      expect(
        (await readParty(result.partyId)).doc().participants[result.creatorParticipantId]?.name,
      ).toBe("Me");
    });
  });
});
