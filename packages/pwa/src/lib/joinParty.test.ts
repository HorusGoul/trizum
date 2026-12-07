// @vitest-environment jsdom

import { Repo, type DocHandle } from "@automerge/automerge-repo";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import * as analytics from "#src/lib/analytics.ts";
import { createPartyAndJoin } from "#src/lib/createParty.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import type { Party } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";
import {
  joinPartyAsNewParticipant,
  JoinPartyValidationError,
  type PendingPartyJoinRef,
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

  test("reuses the flushed participant when retrying after a failed profile flush", async () => {
    const party = await createCreatorOnlyParty();
    const partyHandle: DocHandle<Party> = await repo.find<Party>(party.partyId);
    const partyListHandle = createPartyList(repo);
    const pendingJoinRef: PendingPartyJoinRef = { current: null };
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
      joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: "Dani",
        pendingJoinRef,
      }),
    ).rejects.toThrow("Simulated storage error");

    const firstParticipantId = pendingJoinRef.current?.participantId;

    expect(firstParticipantId).toBeTruthy();
    expect(analytics.trackEvent).not.toHaveBeenCalled();

    const joined = await joinPartyAsNewParticipant({
      repo,
      partyHandle,
      partyListHandle,
      name: "Dani",
      pendingJoinRef,
    });

    flushSpy.mockRestore();

    expect(joined.participantId).toBe(firstParticipantId);
    expect(pendingJoinRef.current).toBeNull();
    expect(Object.keys(partyHandle.doc().participants)).toHaveLength(2);
    expect(analytics.trackEvent).toHaveBeenCalledExactlyOnceWith("party_joined");
  });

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
