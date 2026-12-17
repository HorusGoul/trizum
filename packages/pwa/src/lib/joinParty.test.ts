import type { PartyTimelineChunk } from "#src/models/timeline.ts";
// @vitest-environment jsdom

import * as A from "@automerge/automerge";
import { Repo, type DocHandle } from "@automerge/automerge-repo";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import * as analytics from "#src/lib/analytics.ts";
import { createPartyAndJoin } from "#src/lib/createParty.ts";
import { getPaymentMethods } from "#src/lib/paymentMethods.ts";
import { createPartyHelperFactory } from "#src/hooks/useParty.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import { peerDeliveryOrders, retryWithPeerEdit } from "#src/lib/testing/persistence.ts";
import type { Party } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";
import {
  abandonPendingSelection,
  joinPartyAsNewParticipant,
  JoinPartyValidationError,
  selectExistingParticipant,
  type PendingPartyJoinRef,
  type PendingPartySelectionRef,
} from "./joinParty.ts";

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

function createPartyList(targetRepo: Repo, overrides: Partial<PartyList> = {}) {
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

/** A party made by someone else on their device, with only its creator in it. */
async function createCreatorOnlyParty() {
  const creatorRepo = new Repo({ storage, network: [] });
  const creatorList = createPartyList(creatorRepo, { username: "Carla", phone: "+34600000001" });

  const created = await createPartyAndJoin({
    repo: creatorRepo,
    partyListHandle: creatorList,
    values: { name: "Creator only", currency: "EUR" },
  });

  const creator = structuredClone(
    (await creatorRepo.find<Party>(created.partyId)).doc().participants[
      created.creatorParticipantId
    ],
  );

  await creatorRepo.shutdown();
  vi.restoreAllMocks();
  vi.spyOn(analytics, "trackEvent").mockImplementation(() => undefined);

  return { ...created, creator };
}

/** Makes the first flush that includes `documentId` fail once. */
function failFlushOnce(documentId: DocumentId) {
  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  return vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });
}

/**
 * Runs `beforeFlush` each time a flush includes `documentId`, before it stores anything, as
 * a change synced from another device while the flush is in flight would land.
 */
function onFlush(documentId: DocumentId, beforeFlush: () => void) {
  const originalFlush = repo.flush.bind(repo);

  return vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (docIds?.includes(documentId)) beforeFlush();

    await originalFlush(docIds);
  });
}

/** A party with Alice and Bob besides its creator, and a profile with details to share. */
async function createPartyWithFriends() {
  const party = await createCreatorOnlyParty();
  const partyHandle = await repo.find<Party>(party.partyId);

  partyHandle.change((doc) => {
    doc.participants.alice = {
      id: "alice",
      name: "Alice",
      phone: "+34600000002",
      paymentMethods: { paypal: "alice@example.com" },
    };
    doc.participants.bob = { id: "bob", name: "Bob" };
  });
  await repo.flush([partyHandle.documentId]);

  const partyListHandle = createPartyList(repo, {
    username: "Dani",
    phone: "+34612345678",
    paymentMethods: { venmo: "dani" },
  });

  await repo.flush([partyListHandle.documentId]);

  return { ...party, partyHandle, partyListHandle };
}

describe("joinPartyAsNewParticipant", () => {
  test("adds the invitee next to the creator and survives a reload", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle: DocHandle<Party> = await repo.find<Party>(party.partyId);

    const partyListHandle = createPartyList(repo, {
      phone: "+34612345678",
      paymentMethods: {},
      // SAFETY: Tests use a syntactically opaque media ID; no media document is read.
      avatarId: "avatar-document" as DocumentId,
    });

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "  Dani ",
    });

    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
    expect(joined.name).toBe("Dani");

    const timeline = await repo.find<PartyTimelineChunk>(
      partyHandle.doc().timelineChunkRefs![0].chunkId,
    );

    expect(timeline.doc().entries).toMatchObject([
      { type: "participant.joined", actorId: joined.participantId },
    ]);

    // Snapshot storage BEFORE shutdown so `repo.shutdown()` cannot mask a missed flush.
    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(party.partyId)).doc();
    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedParty.participants[party.creatorParticipantId]).toEqual(party.creator);
    expect(reloadedParty.participants[joined.participantId]).toEqual({
      id: joined.participantId,
      name: "Dani",
      phone: "+34612345678",
      paymentMethods: {},
      avatarId: "avatar-document",
    });
    expect(reloadedList.parties[party.partyId]).toBe(true);
    expect(reloadedList.participantInParties[party.partyId]).toBe(joined.participantId);
    expect(reloadedList.lastUsedAt?.[party.partyId]).toEqual(expect.any(Number));
    expect(reloadedList.username).toBe("Dani");
  });

  test.for(peerDeliveryOrders)(
    "reuses a failed join when payment details arrive %s the retry",
    async (delivery, { onTestFinished }) => {
      const party = await createCreatorOnlyParty();
      const partyHandle: DocHandle<Party> = await repo.find<Party>(party.partyId);
      const partyListHandle = createPartyList(repo);
      const pendingJoinRef: PendingPartyJoinRef = { current: null };
      const flushSpy = failFlushOnce(partyListHandle.documentId);

      await expect(
        joinPartyAsNewParticipant({
          repo,
          partyHandle,
          partyListHandle,
          name: "Dani",
          pendingJoinRef,
        }),
      ).rejects.toThrow("Simulated storage error");

      const firstParticipantId = pendingJoinRef.current!.participantId;

      expect(firstParticipantId).toBeTruthy();
      expect(analytics.trackEvent).not.toHaveBeenCalled();

      flushSpy.mockRestore();

      const {
        result: joined,
        merged,
        reopened,
      } = await retryWithPeerEdit({
        storage,
        onTestFinished,
        party: partyHandle,
        delivery,
        edit(peer, peerParty) {
          const helpers = createPartyHelperFactory({ recalculateBalances: async () => true })(
            peer,
            peerParty,
          );

          helpers.setParticipantDetails(firstParticipantId, { paymentMethods: { venmo: "dani" } });
        },
        retry: () =>
          joinPartyAsNewParticipant({
            repo,
            partyHandle,
            partyListHandle,
            name: "Daniela",
            pendingJoinRef,
          }),
      });

      expect(joined.participantId).toBe(firstParticipantId);
      expect(pendingJoinRef.current).toBeNull();
      expect(Object.keys(merged.participants)).toHaveLength(2);
      expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
      const reloadedList = (await reopened.find<PartyList>(partyListHandle.documentId)).doc();
      expect(reloadedList.participantInParties[party.partyId]).toBe(firstParticipantId);
      expect(merged.participants[firstParticipantId]).toMatchObject({
        name: "Daniela",
        paymentMethods: { venmo: "dani" },
      });

      const history = await repo.find<PartyTimelineChunk>(
        partyHandle.doc().timelineChunkRefs![0].chunkId,
      );

      expect(history.doc().entries).toMatchObject([
        { type: "participant.joined", actorId: firstParticipantId, name: "Daniela" },
      ]);
    },
  );

  test("keeps an existing profile name and copies payment methods detached", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);

    const partyListHandle = createPartyList(repo, {
      username: "Daniela",
      paymentMethods: { paypal: "dani@example.com" },
      archivedParties: { [party.partyId]: true },
    });

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
    });

    partyHandle.change((doc) => {
      doc.participants[joined.participantId]!.paymentMethods!.venmo = "dani";
    });

    expect(partyListHandle.doc().username).toBe("Daniela");
    expect(partyListHandle.doc().archivedParties?.[party.partyId]).toBeUndefined();
    expect(partyListHandle.doc().paymentMethods).toEqual({ paypal: "dani@example.com" });
    expect(partyHandle.doc().participants[joined.participantId]?.paymentMethods).toEqual({
      paypal: "dani@example.com",
      venmo: "dani",
    });
  });

  test("reuses the participant added by an attempt whose party flush failed", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const flushSpy = failFlushOnce(partyHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    expect(pendingJoinRef.current?.participantId).toBeTruthy();
    expect(partyListHandle.doc().parties).toEqual({});

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(joined).toMatchObject({ status: "joined", name: "Dani" });
    expect(Object.keys(partyHandle.doc().participants).sort()).toEqual(
      [party.creatorParticipantId, joined.participantId].sort(),
    );
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBe(joined.participantId);
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
  });

  test.each(["party", "profile"] as const)(
    "applies a name edited after a failed %s flush to the same participant",
    async (failedDocument) => {
      const party = await createCreatorOnlyParty();
      const partyHandle = await repo.find<Party>(party.partyId);
      const partyListHandle = createPartyList(repo);
      const pendingJoinRef: PendingPartyJoinRef = { current: null };

      const flushSpy = failFlushOnce(
        failedDocument === "party" ? partyHandle.documentId : partyListHandle.documentId,
      );

      await expect(
        joinPartyAsNewParticipant({
          repo,
          partyHandle,
          partyListHandle,
          name: "Dan",
          pendingJoinRef,
        }),
      ).rejects.toThrow("Simulated storage error");

      const joined = await joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: " Daniela ",
        pendingJoinRef,
      });

      flushSpy.mockRestore();

      const persisted = storage.snapshot();

      await repo.shutdown();
      repo = new Repo({ storage: persisted, network: [] });

      const reloadedParty = (await repo.find<Party>(party.partyId)).doc();
      const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

      expect(Object.keys(reloadedParty.participants)).toHaveLength(2);
      expect(reloadedParty.participants[joined.participantId]?.name).toBe("Daniela");
      expect(reloadedList.participantInParties[party.partyId]).toBe(joined.participantId);
      expect(reloadedList.username).toBe("Daniela");
      expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
    },
  );

  test("re-adds a pending participant removed before the retry", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const flushSpy = failFlushOnce(partyListHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    const pendingId = pendingJoinRef.current!.participantId;

    // Someone else removed the participant before the profile pointed at it.
    partyHandle.change((doc) => {
      delete doc.participants[pendingId];
    });

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(joined.participantId).toBe(pendingId);
    expect(partyHandle.doc().participants[pendingId]).toEqual({ id: pendingId, name: "Dani" });
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBe(pendingId);

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    expect((await repo.find<Party>(party.partyId)).doc().participants[pendingId]?.name).toBe(
      "Dani",
    );
  });

  test("keeps a membership synced from another device instead of adding a duplicate", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);

    // Another device of the same user already joined as "Dani" and synced both documents.
    partyHandle.change((doc) => {
      doc.participants["synced-dani"] = { id: "synced-dani", name: "Dani" };
    });
    partyListHandle.change((list) => {
      list.parties[party.partyId] = true;
      list.participantInParties[party.partyId] = "synced-dani";
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Daniel",
    });

    expect(result).toEqual({
      status: "already-member",
      participantId: "synced-dani",
      name: "Dani",
    });
    expect(Object.keys(partyHandle.doc().participants).sort()).toEqual(
      [party.creatorParticipantId, "synced-dani"].sort(),
    );
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBe("synced-dani");
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });

  test("keeps a membership synced while a failed attempt was pending", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const flushSpy = failFlushOnce(partyHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    partyHandle.change((doc) => {
      doc.participants["synced-dani"] = { id: "synced-dani", name: "Dani (phone)" };
    });
    partyListHandle.change((list) => {
      list.parties[party.partyId] = true;
      list.participantInParties[party.partyId] = "synced-dani";
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(result).toMatchObject({ status: "already-member", participantId: "synced-dani" });
    expect(pendingJoinRef.current).toBeNull();
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBe("synced-dani");
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });

  test("joins from a legacy profile without a username", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);

    partyListHandle.change((list) => {
      // SAFETY: Profiles created before usernames existed lack this field.
      delete (list as Partial<PartyList>).username;
    });

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
    });

    expect(joined.status).toBe("joined");
    expect(partyListHandle.doc().username).toBe("Dani");
  });

  test.each(["   ", "d".repeat(51)])("rejects the name %j without writing", async (name) => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);

    await expect(
      joinPartyAsNewParticipant({ repo, partyHandle, partyListHandle, name }),
    ).rejects.toThrow(JoinPartyValidationError);
    expect(Object.keys(partyHandle.doc().participants)).toEqual([party.creatorParticipantId]);
    expect(partyListHandle.doc().parties).toEqual({});
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });
});

describe("joinPartyAsNewParticipant when the party changes while it is stored", () => {
  test("removes its participant when a membership syncs during the party flush", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    let hasSynced = false;

    const flushSpy = onFlush(partyHandle.documentId, () => {
      if (hasSynced) return;

      hasSynced = true;
      // Another device of the same user joins as "Dani" while this one stores the party.
      partyHandle.change((doc) => {
        doc.participants["synced-dani"] = { id: "synced-dani", name: "Dani" };
      });
      partyListHandle.change((list) => {
        list.parties[party.partyId] = true;
        list.participantInParties[party.partyId] = "synced-dani";
      });
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Daniel",
    });

    flushSpy.mockRestore();

    expect(result).toEqual({
      status: "already-member",
      participantId: "synced-dani",
      name: "Dani",
    });
    expect(Object.keys(partyHandle.doc().participants).sort()).toEqual(
      [party.creatorParticipantId, "synced-dani"].sort(),
    );
    expect(analytics.trackEvent).not.toHaveBeenCalled();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    expect(Object.keys((await repo.find<Party>(party.partyId)).doc().participants).sort()).toEqual(
      [party.creatorParticipantId, "synced-dani"].sort(),
    );
  });

  test("adds its participant back when it is removed during the profile flush", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    let hasRemoved = false;

    const flushSpy = onFlush(partyListHandle.documentId, () => {
      if (hasRemoved) return;

      hasRemoved = true;
      partyHandle.change((doc) => {
        for (const id of Object.keys(doc.participants)) {
          if (id !== party.creatorParticipantId) delete doc.participants[id];
        }
      });
    });

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
    });

    flushSpy.mockRestore();

    expect(joined.status).toBe("joined");
    expect(partyHandle.doc().participants[joined.participantId]?.name).toBe("Dani");
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBe(joined.participantId);
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
  });

  test("fails without joining when its participant keeps being removed", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    let hasStoredProfile = false;

    function removeOthers() {
      partyHandle.change((doc) => {
        for (const id of Object.keys(doc.participants)) {
          if (id !== party.creatorParticipantId) delete doc.participants[id];
        }
      });
    }

    const originalFlush = repo.flush.bind(repo);

    const flushSpy = vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
      // Once the profile is being stored, every attempt to add the participant back is undone.
      if (docIds?.includes(partyListHandle.documentId)) {
        hasStoredProfile = true;
        removeOthers();
      } else if (hasStoredProfile && docIds?.includes(partyHandle.documentId)) {
        removeOthers();
      }

      await originalFlush(docIds);
    });

    await expect(
      joinPartyAsNewParticipant({ repo, partyHandle, partyListHandle, name: "Dani" }),
    ).rejects.toThrow("removed before the party could be opened");

    flushSpy.mockRestore();

    expect(partyListHandle.doc().parties[party.partyId]).toBeUndefined();
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBeUndefined();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });
});

describe("selectExistingParticipant", () => {
  test.each(["alice", "bob"])(
    "requires confirmation for imported namesake %s",
    async (participantId) => {
      const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

      partyHandle.change((doc) => {
        doc.participants.bob.name = "Alice (2)";
        doc.participants.bob.importedAlias = "Alice";
      });
      const before = partyHandle.doc().participants[participantId];

      await expect(
        selectExistingParticipant({
          repo,
          partyHandle,
          partyListHandle,
          participantId,
          pendingSelectionRef: { current: null },
          pendingJoinRef: { current: null },
        }),
      ).rejects.toThrow("needs confirmation");
      expect(partyListHandle.doc().participantInParties[partyId]).toBeUndefined();
      expect(partyHandle.doc().participants[participantId]).toEqual(before);
    },
  );

  test("checks for namesakes again after awaiting a pending join cleanup", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    const selection = selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef: { current: null },
      pendingJoinRef: { current: null },
    });

    partyHandle.change((doc) => {
      doc.participants.alice.name = " BÓB ";
    });

    await expect(selection).rejects.toThrow("needs confirmation");
    expect(partyHandle.doc().participants.bob).toEqual({ id: "bob", name: "Bob" });
    expect(partyListHandle.doc().participantInParties[partyId]).toBeUndefined();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });

  test("joins as an existing participant with the profile details", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    const selected = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
    });

    expect(selected).toEqual({ status: "joined", participantId: "bob", name: "Bob" });

    const timeline = await repo.find<PartyTimelineChunk>(
      partyHandle.doc().timelineChunkRefs![0].chunkId,
    );

    expect(timeline.doc().entries).toMatchObject([
      { type: "participant.joined", actorId: selected.participantId },
    ]);
    expect(partyHandle.doc().participants.bob).toEqual({
      id: "bob",
      name: "Bob",
      phone: "+34612345678",
      paymentMethods: { venmo: "dani" },
    });
    expect(partyListHandle.doc().participantInParties[partyId]).toBe("bob");
    expect(pendingSelectionRef.current).toBeNull();
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
  });

  test("gives the first choice its own details back when switching after a failed flush", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const flushSpy = failFlushOnce(partyHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    expect(partyHandle.doc().timelineChunkRefs).toBeUndefined();
    // The profile details were copied onto Alice in memory before the flush failed.
    expect(partyHandle.doc().participants.alice?.phone).toBe("+34612345678");

    const selected = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
    });

    flushSpy.mockRestore();

    expect(selected.status).toBe("joined");

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();

    expect(reloadedParty.participants.alice).toEqual({
      id: "alice",
      name: "Alice",
      phone: "+34600000002",
      paymentMethods: { paypal: "alice@example.com" },
    });
    expect(reloadedParty.participants.bob).toEqual({
      id: "bob",
      name: "Bob",
      phone: "+34612345678",
      paymentMethods: { venmo: "dani" },
    });
    expect(
      (await repo.find<PartyList>(partyListHandle.documentId)).doc().participantInParties[partyId],
    ).toBe("bob");
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
  });

  test("adding myself after a failed profile flush joins as someone new", async () => {
    const { partyHandle, partyListHandle, partyId, creatorParticipantId } =
      await createPartyWithFriends();

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const flushSpy = failFlushOnce(partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    // Alice is the profile's participant in memory only; that is not a synced membership.
    expect(partyListHandle.doc().participantInParties[partyId]).toBe("alice");

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
      pendingJoinRef,
      pendingSelectionRef,
    });

    flushSpy.mockRestore();

    expect(joined.status).toBe("joined");
    expect(joined.participantId).not.toBe("alice");
    expect(pendingSelectionRef.current).toBeNull();
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();
    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedParty.participants.alice).toEqual({
      id: "alice",
      name: "Alice",
      phone: "+34600000002",
      paymentMethods: { paypal: "alice@example.com" },
    });
    expect(Object.keys(reloadedParty.participants).sort()).toEqual(
      ["alice", "bob", creatorParticipantId, joined.participantId].sort(),
    );
    expect(reloadedList.participantInParties[partyId]).toBe(joined.participantId);
  });

  test("picking someone after a failed join removes the participant it added", async () => {
    const { partyHandle, partyListHandle, partyId, creatorParticipantId } =
      await createPartyWithFriends();

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const flushSpy = failFlushOnce(partyListHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    const selected = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(selected.status).toBe("joined");
    expect(pendingJoinRef.current).toBeNull();
    expect(Object.keys(partyHandle.doc().participants).sort()).toEqual(
      ["alice", "bob", creatorParticipantId].sort(),
    );
    expect(partyListHandle.doc().participantInParties[partyId]).toBe("bob");
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
  });

  test.each(["party", "profile"] as const)(
    "fails without joining when the participant is removed during the %s flush",
    async (flushedDocument) => {
      const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
      const pendingSelectionRef: PendingPartySelectionRef = { current: null };

      const flushSpy = onFlush(
        flushedDocument === "party" ? partyHandle.documentId : partyListHandle.documentId,
        () => {
          if (!partyHandle.doc().participants.bob) return;

          partyHandle.change((doc) => {
            delete doc.participants.bob;
          });
        },
      );

      await expect(
        selectExistingParticipant({
          repo,
          partyHandle,
          partyListHandle,
          participantId: "bob",
          pendingSelectionRef,
        }),
      ).rejects.toThrow("removed before the party could be opened");

      flushSpy.mockRestore();

      expect(partyListHandle.doc().parties[partyId]).toBeUndefined();
      expect(partyListHandle.doc().participantInParties[partyId]).toBeUndefined();
      expect(pendingSelectionRef.current).toBeNull();
      expect(analytics.trackEvent).not.toHaveBeenCalled();

      const persisted = storage.snapshot();

      await repo.shutdown();
      repo = new Repo({ storage: persisted, network: [] });

      const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

      expect(reloadedList.participantInParties[partyId]).toBeUndefined();
    },
  );

  test("switches back to the earlier participant when the new one is removed", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.parties[partyId] = true;
      list.participantInParties[partyId] = "alice";
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    const flushSpy = onFlush(partyListHandle.documentId, () => {
      if (!partyHandle.doc().participants.bob) return;

      partyHandle.change((doc) => {
        delete doc.participants.bob;
      });
    });

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "bob",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("removed before the party could be opened");

    flushSpy.mockRestore();

    expect(partyListHandle.doc().parties[partyId]).toBe(true);
    expect(partyListHandle.doc().participantInParties[partyId]).toBe("alice");
    expect(analytics.trackEvent).not.toHaveBeenCalled();
  });
});

describe("concurrent participant settings and self-join", () => {
  test("keeps both a creator's rename and an invitee who joined on another replica", async () => {
    const party = await createCreatorOnlyParty();
    const creatorHandle = await repo.find<Party>(party.partyId);

    creatorHandle.change((doc) => {
      doc.participants["ben-id"] = { id: "ben-id", name: "Ben" };
    });

    // Replica B starts from the same history, as a synced invitee device would.
    const inviteeRepo = new Repo({ network: [] });

    const inviteeHandle = inviteeRepo.import<Party>(A.save(creatorHandle.doc()), {
      docId: party.partyId,
    });

    const inviteeList = createPartyList(inviteeRepo);

    // Replica A: the creator saves the participants settings form from their snapshot.
    const helpers = createPartyHelperFactory({ recalculateBalances: async () => true })(
      repo,
      creatorHandle,
    );

    await helpers.updateParticipants({
      added: [{ id: "new-id", name: "Nora" }],
      updated: {
        [party.creatorParticipantId]: { name: "Carla R." },
        "ben-id": { isArchived: true },
      },
    });

    // Replica B: the invitee adds themselves concurrently.
    const joined = await joinPartyAsNewParticipant({
      repo: inviteeRepo,
      partyHandle: inviteeHandle,
      partyListHandle: inviteeList,
      name: "Dani",
    });

    creatorHandle.merge(inviteeHandle);
    inviteeHandle.merge(creatorHandle);

    for (const merged of [creatorHandle.doc(), inviteeHandle.doc()]) {
      expect(merged.participants[party.creatorParticipantId]).toMatchObject({ name: "Carla R." });
      expect(merged.participants["ben-id"]).toEqual({
        id: "ben-id",
        name: "Ben",
        isArchived: true,
      });
      expect(merged.participants["new-id"]).toEqual({ id: "new-id", name: "Nora" });
      expect(merged.participants[joined.participantId]).toEqual({
        id: joined.participantId,
        name: "Dani",
      });
    }

    await inviteeRepo.shutdown();
  });
});

describe("joinParty rollbacks", () => {
  function removeEveryoneBut(partyHandle: DocHandle<Party>, keptIds: readonly string[]) {
    partyHandle.change((doc) => {
      for (const id of Object.keys(doc.participants)) {
        if (!keptIds.includes(id)) delete doc.participants[id];
      }
    });
  }

  test("keeps a membership synced during the profile flush instead of joining twice", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    let hasSynced = false;

    const flushSpy = onFlush(partyListHandle.documentId, () => {
      if (hasSynced) return;

      hasSynced = true;
      // Another device of the same user joined as Alice while this one stores the profile.
      partyHandle.change((doc) => {
        doc.participants.alice = { id: "alice", name: "Alice" };
      });
      partyListHandle.change((list) => {
        list.parties[party.partyId] = true;
        list.participantInParties[party.partyId] = "alice";
      });
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(result).toEqual({ status: "already-member", participantId: "alice", name: "Alice" });
    expect(pendingJoinRef.current).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    expect(Object.keys((await repo.find<Party>(party.partyId)).doc().participants).sort()).toEqual(
      [party.creatorParticipantId, "alice"].sort(),
    );
  });

  test("undoes an earlier attempt's membership when its participant keeps being removed", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    // The failed attempt left its membership and profile name in memory.
    expect(partyListHandle.doc().participantInParties[party.partyId]).toBe(
      pendingJoinRef.current!.participantId,
    );
    expect(partyListHandle.doc().username).toBe("Dani");

    const removingFlush = onFlush(partyHandle.documentId, () =>
      removeEveryoneBut(partyHandle, [party.creatorParticipantId]),
    );

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("removed before the profile could point at it");

    removingFlush.mockRestore();

    expect(pendingJoinRef.current).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.parties[party.partyId]).toBeUndefined();
    expect(reloadedList.participantInParties[party.partyId]).toBeUndefined();
    expect(reloadedList.lastUsedAt?.[party.partyId]).toBeUndefined();
    expect(reloadedList.username).toBe("");
  });

  test("undoes an earlier choice's membership when the participant is removed before a retry", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    expect(partyListHandle.doc().participantInParties[partyId]).toBe("alice");

    // Someone removes Alice before the user retries.
    partyHandle.change((doc) => {
      delete doc.participants.alice;
    });

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("no longer exists");

    expect(pendingSelectionRef.current).toBeNull();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.parties[partyId]).toBeUndefined();
    expect(reloadedList.participantInParties[partyId]).toBeUndefined();
  });

  test("keeps payment methods another device changed while giving details back", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    // Alice edits her own PayPal on another device meanwhile.
    partyHandle.change((doc) => {
      doc.participants.alice!.paymentMethods = { paypal: "alice.new@example.com" };
    });

    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
    });

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    expect((await repo.find<Party>(partyId)).doc().participants.alice).toEqual({
      id: "alice",
      name: "Alice",
      // Untouched since this device copied the profile phone, so it is given back.
      phone: "+34600000002",
      // Changed elsewhere since, so it is kept.
      paymentMethods: { paypal: "alice.new@example.com" },
    });
  });

  test("clears the profile name an abandoned join filled in", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const pendingJoinRef: PendingPartyJoinRef = { current: null };

    partyListHandle.change((list) => {
      list.username = "";
    });

    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Danny",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    expect(partyListHandle.doc().username).toBe("Danny");

    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
      pendingJoinRef,
    });

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.username).toBe("");
    expect(reloadedList.participantInParties[partyId]).toBe("bob");
  });

  test("restores the archive and last opened time after a failed switch", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.parties[partyId] = true;
      list.participantInParties[partyId] = "alice";
      list.archivedParties = { [partyId]: true };
      list.lastUsedAt = { [partyId]: 1234 };
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    const flushSpy = onFlush(partyListHandle.documentId, () => {
      if (!partyHandle.doc().participants.bob) return;

      partyHandle.change((doc) => {
        delete doc.participants.bob;
      });
    });

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "bob",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("removed before the party could be opened");

    flushSpy.mockRestore();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.participantInParties[partyId]).toBe("alice");
    expect(reloadedList.archivedParties?.[partyId]).toBe(true);
    expect(reloadedList.lastUsedAt?.[partyId]).toBe(1234);
  });

  test("picking the participant a failed join added keeps it", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    const provisionalId = pendingJoinRef.current!.participantId;

    const selected = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: provisionalId,
      pendingSelectionRef,
      pendingJoinRef,
    });

    expect(selected).toEqual({ status: "joined", participantId: provisionalId, name: "Dani" });
    expect(partyHandle.doc().participants[provisionalId]?.name).toBe("Dani");
    expect(partyListHandle.doc().participantInParties[partyId]).toBe(provisionalId);
    expect(pendingJoinRef.current).toBeNull();
  });

  test("adopts a synced membership arriving during an existing-participant profile flush and restores copied details", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.phone = "+34699999999";
      list.paymentMethods = { paypal: "me@example.com", venmo: "@me" };
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    const flushSpy = onFlush(partyListHandle.documentId, () => {
      if (partyListHandle.doc().participantInParties[partyId] === "bob") return;

      partyListHandle.change((list) => {
        list.parties[partyId] = true;
        list.participantInParties[partyId] = "bob";
      });
    });

    const selected = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "alice",
      pendingSelectionRef,
    });

    flushSpy.mockRestore();

    expect(selected).toEqual({ status: "already-member", participantId: "bob", name: "Bob" });
    expect(analytics.trackEvent).not.toHaveBeenCalled();
    expect(pendingSelectionRef.current).toBeNull();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();
    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedParty.participants.alice).toEqual({
      id: "alice",
      name: "Alice",
      phone: "+34600000002",
      paymentMethods: { paypal: "alice@example.com" },
    });
    expect(reloadedList.participantInParties[partyId]).toBe("bob");
  });

  test("restores untouched payment methods individually when another method was concurrently edited", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.paymentMethods = { paypal: "me@example.com", venmo: "@me" };
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    // Another device updates Alice's PayPal before the user switches their pick to Bob.
    partyHandle.change((doc) => {
      doc.participants.alice.paymentMethods!.paypal = "alice-new@example.com";
    });

    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
    });

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();

    expect(reloadedParty.participants.alice.paymentMethods).toEqual({
      paypal: "alice-new@example.com",
    });
    expect(reloadedParty.participants.bob.paymentMethods).toEqual({
      paypal: "me@example.com",
      venmo: "@me",
    });
  });

  test("adopts a synced membership that arrives while restoring a removed self-join participant", async () => {
    const { partyHandle, partyListHandle, partyId, creatorParticipantId } =
      await createPartyWithFriends();

    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    let removedOnce = false;
    let syncedDuringRestore = false;

    const realFlush = repo.flush.bind(repo);
    const flushSpy = vi.spyOn(repo, "flush");

    flushSpy.mockImplementation(async (docIds) => {
      await realFlush(docIds);

      if (docIds?.includes(partyListHandle.documentId) && !removedOnce) {
        removedOnce = true;

        const id = pendingJoinRef.current!.participantId;

        partyHandle.change((doc) => {
          delete doc.participants[id];
        });

        return;
      }

      if (removedOnce && !syncedDuringRestore && docIds?.includes(partyId)) {
        syncedDuringRestore = true;
        partyListHandle.change((list) => {
          list.parties[partyId] = true;
          list.participantInParties[partyId] = "alice";
        });
      }
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Eli",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(result).toEqual({ status: "already-member", participantId: "alice", name: "Alice" });
    expect(analytics.trackEvent).not.toHaveBeenCalled();
    expect(Object.keys(partyHandle.doc().participants).sort()).toEqual(
      ["alice", "bob", creatorParticipantId].sort(),
    );
  });

  test("flushes provisional participant deletion on retry after an earlier deletion flush fails", async () => {
    const { partyHandle, partyListHandle, partyId, creatorParticipantId } =
      await createPartyWithFriends();

    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    let partyFlushCount = 0;

    const realFlush = repo.flush.bind(repo);
    const flushSpy = vi.spyOn(repo, "flush");

    flushSpy.mockImplementation(async (docIds) => {
      if (docIds?.includes(partyId)) {
        partyFlushCount += 1;

        if (partyFlushCount === 1) {
          await realFlush(docIds);
          // Another device joins the profile while the party flush finishes.
          partyListHandle.change((list) => {
            list.parties[partyId] = true;
            list.participantInParties[partyId] = "alice";
          });

          return;
        }

        if (partyFlushCount === 2) {
          throw new Error("Simulated deletion flush error");
        }
      }

      await realFlush(docIds);
    });

    await expect(
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Eli",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated deletion flush error");

    const retried = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Eli",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(retried).toEqual({ status: "already-member", participantId: "alice", name: "Alice" });
    expect(pendingJoinRef.current).toBeNull();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();

    expect(Object.keys(reloadedParty.participants).sort()).toEqual(
      ["alice", "bob", creatorParticipantId].sort(),
    );
  });

  test("clears a filled blank profile name when a synced membership wins during the profile flush", async () => {
    const { partyHandle, partyListHandle, partyId, creatorParticipantId } =
      await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.username = "";
    });

    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    let syncedOnce = false;

    const flushSpy = onFlush(partyListHandle.documentId, () => {
      if (syncedOnce) return;

      syncedOnce = true;
      partyListHandle.change((list) => {
        list.parties[partyId] = true;
        list.participantInParties[partyId] = "alice";
      });
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Eli",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(result).toEqual({ status: "already-member", participantId: "alice", name: "Alice" });
    expect(analytics.trackEvent).not.toHaveBeenCalled();

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();
    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.username).toBe("");
    expect(reloadedList.participantInParties[partyId]).toBe("alice");
    expect(Object.keys(reloadedParty.participants).sort()).toEqual(
      ["alice", "bob", creatorParticipantId].sort(),
    );
  });

  test("flushes an adopted membership synced during an existing-participant join so it survives reload", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    let syncedAfterFirstFlush = false;

    const realFlush = repo.flush.bind(repo);
    const flushSpy = vi.spyOn(repo, "flush");

    // Inject Bob's winning membership AFTER the first profile flush resolves, so only the
    // adoption flush persists it to storage.
    flushSpy.mockImplementation(async (docIds) => {
      await realFlush(docIds);

      if (!syncedAfterFirstFlush && docIds?.includes(partyListHandle.documentId)) {
        syncedAfterFirstFlush = true;
        partyListHandle.change((list) => {
          list.parties[partyId] = true;
          list.participantInParties[partyId] = "bob";
        });
      }
    });

    const result = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "alice",
      pendingSelectionRef,
    });

    flushSpy.mockRestore();

    expect(result).toEqual({ status: "already-member", participantId: "bob", name: "Bob" });

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.participantInParties[partyId]).toBe("bob");
  });

  test("flushes an adopted membership synced during a self-join profile flush when profile already had a username", async () => {
    const { partyHandle, partyListHandle, partyId, creatorParticipantId } =
      await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.username = "ExistingUser";
    });
    await repo.flush([partyListHandle.documentId]);

    const pendingJoinRef: PendingPartyJoinRef = { current: null };
    let syncedAfterFirstFlush = false;

    const realFlush = repo.flush.bind(repo);
    const flushSpy = vi.spyOn(repo, "flush");

    // Inject Alice's winning membership AFTER the first profile flush resolves, so only the
    // adoption flush persists it to storage.
    flushSpy.mockImplementation(async (docIds) => {
      await realFlush(docIds);

      if (!syncedAfterFirstFlush && docIds?.includes(partyListHandle.documentId)) {
        syncedAfterFirstFlush = true;
        partyListHandle.change((list) => {
          list.parties[partyId] = true;
          list.participantInParties[partyId] = "alice";
        });
      }
    });

    const result = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Eli",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(result).toEqual({ status: "already-member", participantId: "alice", name: "Alice" });

    const persisted = storage.snapshot();

    await repo.shutdown();
    repo = new Repo({ storage: persisted, network: [] });

    const reloadedParty = (await repo.find<Party>(partyId)).doc();
    const reloadedList = (await repo.find<PartyList>(partyListHandle.documentId)).doc();

    expect(reloadedList.participantInParties[partyId]).toBe("alice");
    expect(Object.keys(reloadedParty.participants).sort()).toEqual(
      ["alice", "bob", creatorParticipantId].sort(),
    );
  });

  test("preserves a concurrent PayPal edit on a second replica when rolling back a Venmo write", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.paymentMethods = { paypal: "alice@example.com", venmo: "@me" };
    });

    const replicaB = new Repo({ network: [] });
    const replicaBHandle = replicaB.import<Party>(A.save(partyHandle.doc()), { docId: partyId });

    // Replica B concurrently edits Alice's PayPal handle.
    replicaBHandle.change((doc) => {
      doc.participants.alice.paymentMethods!.paypal = "alice-updated@example.com";
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };
    const failingFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    // Merge Replica B's concurrent PayPal edit into Replica A before rolling back Alice.
    partyHandle.merge(replicaBHandle);

    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "bob",
      pendingSelectionRef,
    });

    expect(partyHandle.doc().participants.alice.paymentMethods).toEqual({
      paypal: "alice-updated@example.com",
    });

    await replicaB.shutdown();
  });

  test("returns already-member without emitting party_joined when another replica claims the same participant during party flush", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();
    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    const flushSpy = onFlush(partyId, () => {
      if (partyListHandle.doc().participantInParties[partyId] === "alice") return;

      partyListHandle.change((list) => {
        list.parties[partyId] = true;
        list.participantInParties[partyId] = "alice";
      });
    });

    const selected = await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "alice",
      pendingSelectionRef,
    });

    flushSpy.mockRestore();

    expect(selected).toEqual({ status: "already-member", participantId: "alice", name: "Alice" });
    expect(analytics.trackEvent).not.toHaveBeenCalled();
    expect(pendingSelectionRef.current).toBeNull();
  });

  test("preserves a concurrent PayPal edit on a second replica when a profile without paymentMethods joins or rolls back to an absent map", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    // Case 1: Profile has no paymentMethods; Alice has an existing map. Replica B concurrently
    // adds a Venmo entry on Alice while Replica A joins as Alice.
    partyListHandle.change((list) => {
      delete list.paymentMethods;
    });

    const replicaB1 = new Repo({ network: [] });
    const replicaB1Handle = replicaB1.import<Party>(A.save(partyHandle.doc()), { docId: partyId });

    replicaB1Handle.change((doc) => {
      doc.participants.alice.paymentMethods!.venmo = "@alice-concurrent";
    });

    const pendingSelectionRef1: PendingPartySelectionRef = { current: null };

    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "alice",
      pendingSelectionRef: pendingSelectionRef1,
    });

    partyHandle.merge(replicaB1Handle);
    expect(partyHandle.doc().participants.alice.paymentMethods?.venmo).toBe("@alice-concurrent");
    await replicaB1.shutdown();

    // Case 2: Bob starts with NO paymentMethods map. Replica A copies Venmo onto Bob, fails
    // profile flush, rolls back Bob when switching to Alice, and THEN merges Replica B's
    // concurrent PayPal addition on Bob.
    const party2 = await createPartyWithFriends();

    party2.partyListHandle.change((list) => {
      list.paymentMethods = { venmo: "@me" };
    });

    const replicaB2 = new Repo({ network: [] });

    const replicaB2Handle = replicaB2.import<Party>(A.save(party2.partyHandle.doc()), {
      docId: party2.partyId,
    });

    const pendingSelectionRef2: PendingPartySelectionRef = { current: null };
    const failingFlush = failFlushOnce(party2.partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle: party2.partyHandle,
        partyListHandle: party2.partyListHandle,
        participantId: "bob",
        pendingSelectionRef: pendingSelectionRef2,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    // Replica B concurrently sets PayPal on Bob (after merging or independently).
    replicaB2Handle.merge(party2.partyHandle);
    replicaB2Handle.change((doc) => {
      doc.participants.bob.paymentMethods ??= {};
      doc.participants.bob.paymentMethods.paypal = "bob-concurrent@example.com";
    });

    // Replica A switches to Alice, rolling back Bob's Venmo without deleting Bob's map.
    await selectExistingParticipant({
      repo,
      partyHandle: party2.partyHandle,
      partyListHandle: party2.partyListHandle,
      participantId: "alice",
      pendingSelectionRef: pendingSelectionRef2,
    });

    // Merging Replica B AFTER rollback keeps Bob's concurrent PayPal and drops Venmo.
    party2.partyHandle.merge(replicaB2Handle);
    expect(party2.partyHandle.doc().participants.bob.paymentMethods).toEqual({
      paypal: "bob-concurrent@example.com",
    });

    await replicaB2.shutdown();
  });

  test("preserves the legacy phone-to-Bizum fallback when joining or rolling back into an existing paymentMethods map", async () => {
    // Path 1: Phone-only legacy profile joins as Alice (who already has a paymentMethods map).
    const { partyHandle, partyListHandle } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.phone = "+34612345678";
      delete list.paymentMethods;
    });

    const pendingSelectionRef1: PendingPartySelectionRef = { current: null };

    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "alice",
      pendingSelectionRef: pendingSelectionRef1,
    });

    expect(getPaymentMethods(partyHandle.doc().participants.alice)).toEqual({
      bizum: "+34612345678",
    });

    // Path 2: Phone-only legacy participant Bob has Venmo copied onto him, flush fails, then
    // rollback restores Bob when switching to Alice.
    const party2 = await createPartyWithFriends();

    party2.partyHandle.change((doc) => {
      doc.participants.bob.phone = "+34600000009";
      delete doc.participants.bob.paymentMethods;
    });
    party2.partyListHandle.change((list) => {
      list.phone = "+34699999999";
      list.paymentMethods = { venmo: "@me" };
    });

    const pendingSelectionRef2: PendingPartySelectionRef = { current: null };
    const failingFlush = failFlushOnce(party2.partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle: party2.partyHandle,
        partyListHandle: party2.partyListHandle,
        participantId: "bob",
        pendingSelectionRef: pendingSelectionRef2,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingFlush.mockRestore();

    await selectExistingParticipant({
      repo,
      partyHandle: party2.partyHandle,
      partyListHandle: party2.partyListHandle,
      participantId: "alice",
      pendingSelectionRef: pendingSelectionRef2,
    });

    expect(party2.partyHandle.doc().participants.bob.phone).toBe("+34600000009");
    expect(getPaymentMethods(party2.partyHandle.doc().participants.bob)).toEqual({
      bizum: "+34600000009",
    });
  });

  test("re-reads the new target participant after rolling back an earlier selection so synced payment details are preserved on abandon", async () => {
    const { partyHandle, partyListHandle } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.phone = "+34612345678";
      delete list.paymentMethods;
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    // Attempt 1: pick Alice, profile flush fails.
    const failingProfileFlush = failFlushOnce(partyListHandle.documentId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "alice",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingProfileFlush.mockRestore();

    // Attempt 2: switch to Bob. While Alice's rollback flushes the party, Bob's PayPal syncs in.
    // Then Bob's profile flush also fails, and we abandon the selection.
    let syncedBobOnce = false;
    let failedBobProfileOnce = false;
    const realFlush = repo.flush.bind(repo);
    const flushSpy = vi.spyOn(repo, "flush");

    flushSpy.mockImplementation(async (docIds) => {
      await realFlush(docIds);

      if (!syncedBobOnce && docIds?.includes(partyHandle.documentId)) {
        syncedBobOnce = true;
        partyHandle.change((doc) => {
          doc.participants.bob.paymentMethods = { paypal: "bob-synced@example.com" };
        });

        return;
      }

      if (syncedBobOnce && !failedBobProfileOnce && docIds?.includes(partyListHandle.documentId)) {
        failedBobProfileOnce = true;
        throw new Error("Simulated Bob profile flush error");
      }
    });

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "bob",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated Bob profile flush error");

    flushSpy.mockRestore();

    await abandonPendingSelection({ repo, partyHandle, partyListHandle, pendingSelectionRef });

    expect(getPaymentMethods(partyHandle.doc().participants.bob)).toEqual({
      paypal: "bob-synced@example.com",
    });
  });

  test("preserves an independently created offline paymentMethods map when rolling back an unflushed map creation", async () => {
    const { partyHandle, partyListHandle, partyId } = await createPartyWithFriends();

    partyListHandle.change((list) => {
      list.paymentMethods = { venmo: "@me" };
    });

    const replicaB = new Repo({ network: [] });
    const replicaBHandle = replicaB.import<Party>(A.save(partyHandle.doc()), { docId: partyId });

    // Replica B independently creates Bob's previously absent paymentMethods map offline.
    replicaBHandle.change((doc) => {
      doc.participants.bob.paymentMethods = { paypal: "bob-offline@example.com" };
    });

    const pendingSelectionRef: PendingPartySelectionRef = { current: null };

    // Replica A's party flush fails before Bob's new map ever leaves Replica A.
    const failingPartyFlush = failFlushOnce(partyId);

    await expect(
      selectExistingParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId: "bob",
        pendingSelectionRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    failingPartyFlush.mockRestore();

    // Switching to Alice rolls back Bob's unflushed map creation.
    await selectExistingParticipant({
      repo,
      partyHandle,
      partyListHandle,
      participantId: "alice",
      pendingSelectionRef,
    });

    // Merging Replica B AFTER rollback preserves Bob's independently created PayPal map.
    partyHandle.merge(replicaBHandle);
    expect(getPaymentMethods(partyHandle.doc().participants.bob)).toEqual({
      paypal: "bob-offline@example.com",
    });

    await replicaB.shutdown();
  });
});
