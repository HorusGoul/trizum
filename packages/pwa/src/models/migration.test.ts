import {
  generateAutomergeUrl,
  parseAutomergeUrl,
  Repo,
  type DocHandle,
} from "@automerge/automerge-repo";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { PartyExpenseChunk } from "./party";
import type { Party } from "./party";
import type { PartyList } from "./partyList";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import { appWorker } from "#src/lib/appWorker/client.ts";
import { i18n } from "@lingui/core";
import { getPartyHelpers } from "#src/hooks/useParty.ts";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import { calculateExpenseHash } from "./expense";
import { migrationDataSchema } from "../lib/api/migrationContract";
import { parseTricountData, type TricountResponse } from "../lib/tricountMigration";

import { createPartyFromMigrationData, type MigrationData } from "./migration";

const testRepos: Repo[] = [];

function createMockRepo() {
  const repo = new Repo({ network: [] });
  testRepos.push(repo);
  const create = vi.spyOn(repo, "create");

  return {
    repo,
    create,
    getLastCreatedHandle() {
      const result = create.mock.results.at(-1);

      if (!result || result.type !== "return")
        throw new Error("Expected a created document handle");

      // SAFETY: This fixture observes only the Party created by the helper under test.
      const handle = result.value as DocHandle<Party>;

      return handle;
    },
  };
}

function createMigrationData(
  partyOverrides: Partial<MigrationData["party"]> = {},
  dataOverrides: Partial<Pick<MigrationData, "expenses" | "photos">> = {},
): MigrationData {
  return {
    party: {
      type: "party",
      name: "Andalusian Point",
      description: "Trip to the best place in the world",
      currency: "EUR",
      participants: {},
      ...partyOverrides,
    },
    expenses: dataOverrides.expenses ?? [],
    photos: dataOverrides.photos ?? [],
  };
}

function createLunch(): MigrationData["expenses"][number] {
  return {
    name: "Lunch",
    paidAt: "2026-01-01T00:00:00.000Z",
    paidBy: { alice: 1000 },
    shares: { alice: { type: "divide", value: 1 }, bob: { type: "divide", value: 1 } },
    photos: [],
  };
}

function createPartyList(repo: Repo) {
  // SAFETY: These tests never read the placeholder ID.
  return repo.create<PartyList>({
    id: "" as PartyList["id"],
    type: "partyList",
    username: "",
    phone: "",
    parties: {},
    participantInParties: {},
  });
}

describe("createPartyFromMigrationData", () => {
  beforeEach(() => {
    i18n.load("en", {});
    i18n.activate("en");
  });

  afterEach(async () => {
    await Promise.all(testRepos.splice(0).map((repo) => repo.shutdown()));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("rejects failed attachment downloads before creating media", async () => {
    const mockRepo = createMockRepo();
    const response = new Response("Not found", { status: 404 });
    const readBlob = vi.spyOn(response, "blob");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response));

    await expect(
      createPartyFromMigrationData({
        repo: mockRepo.repo,
        data: createMigrationData(
          {},
          { photos: [{ id: "receipt", url: "https://example.com/receipt.jpg" }] },
        ),
        importAttachments: true,
      }),
    ).rejects.toThrow("Error importing photos: Could not import attachment (HTTP 404)");
    expect(readBlob).not.toHaveBeenCalled();
    expect(mockRepo.create).toHaveBeenCalledOnce();
    expect(mockRepo.getLastCreatedHandle().doc().chunkRefs).toEqual([]);
  });

  test("omits an undefined party symbol before creating the Automerge document", async () => {
    const mockRepo = createMockRepo();

    await expect(
      createPartyFromMigrationData({
        repo: mockRepo.repo,
        data: createMigrationData(),
      }),
    ).resolves.toBe(mockRepo.getLastCreatedHandle().documentId);

    expect(mockRepo.getLastCreatedHandle().doc()).not.toHaveProperty("symbol");
  });

  test("preserves the party symbol when migration data includes one", async () => {
    const mockRepo = createMockRepo();

    await createPartyFromMigrationData({
      repo: mockRepo.repo,
      data: createMigrationData({
        symbol: "🏕️",
      }),
    });

    expect(mockRepo.getLastCreatedHandle().doc()).toMatchObject({
      symbol: "🏕️",
    });
  });

  test("imports expenses even when the browser has no idle time", async () => {
    const { repo } = createMockRepo();

    const requestIdleCallback = vi.fn<typeof window.requestIdleCallback>(() => 1);

    vi.stubGlobal("window", { requestIdleCallback });

    const partyId = await createPartyFromMigrationData({
      repo,
      data: createMigrationData(
        { participants: { alice: { id: "alice", name: "Alice" } } },
        {
          expenses: [
            {
              name: "Lunch",
              paidAt: "2026-01-01T00:00:00.000Z",
              paidBy: { alice: 1000 },
              shares: { alice: { type: "divide", value: 1 } },
              photos: [],
            },
          ],
        },
      ),
    });

    const party = (await repo.find<Party>(partyId)).doc();
    const chunk = (await repo.find<PartyExpenseChunk>(party.chunkRefs[0]!.chunkId)).doc();
    expect(chunk.expenses).toHaveLength(1);
    expect(chunk.expenses[0]).toMatchObject({ name: "Lunch", paidBy: { alice: 1000 } });
  });

  test("stores the finished party in the profile, waiting for the user to pick who they are", async () => {
    const storage = createMemoryStorage();
    const repo = new Repo({ storage, network: [] });
    testRepos.push(repo);

    const partyListHandle = createPartyList(repo);

    const partyId = await createPartyFromMigrationData({
      repo,
      data: createMigrationData({ participants: { alice: { id: "alice", name: "Alice" } } }),
      partyListHandle,
    });

    const reopened = new Repo({ storage: storage.snapshot(), network: [] });
    testRepos.push(reopened);
    const partyList = (await reopened.find<PartyList>(partyListHandle.documentId)).doc();
    expect(partyList.parties).toEqual({ [partyId]: true });
    expect(partyList.participantInParties).toEqual({});
    expect((await reopened.find<Party>(partyId)).doc().name).toBe("Andalusian Point");
  });

  test("imports while the repo has an unavailable document open", async () => {
    const storage = createMemoryStorage();
    const repo = new Repo({ storage, network: [] });
    testRepos.push(repo);
    const partyListHandle = createPartyList(repo);
    const { documentId } = parseAutomergeUrl(generateAutomergeUrl());
    await expect(repo.find(documentId)).rejects.toThrow("unavailable");

    const partyId = await createPartyFromMigrationData({
      repo,
      data: createMigrationData({}, { expenses: [createLunch()] }),
      partyListHandle,
    });

    const reopened = new Repo({ storage: storage.snapshot(), network: [] });
    testRepos.push(reopened);
    const [ref] = (await reopened.find<Party>(partyId)).doc().chunkRefs;
    const chunk = await reopened.find<PartyExpenseChunk>(ref!.chunkId);
    expect(chunk.doc().expenses).toMatchObject([{ name: "Lunch" }]);
    expect((await reopened.find(ref!.balancesId)).isReady()).toBe(true);

    // Shutting the repo down flushes every document it has open.
    repo.delete(documentId);
  });

  test("lists one party when saving the profile fails and the import is retried", async () => {
    const { repo } = createMockRepo();
    const partyListHandle = createPartyList(repo);
    const data = createMigrationData();

    vi.spyOn(repo, "flush").mockImplementation(async (ids) => {
      if (ids?.includes(partyListHandle.documentId)) throw new Error("storage full");
    });
    await expect(createPartyFromMigrationData({ repo, data, partyListHandle })).rejects.toThrow(
      "storage full",
    );
    expect(partyListHandle.doc().parties).toEqual({});

    vi.mocked(repo.flush).mockRestore();
    const partyId = await createPartyFromMigrationData({ repo, data, partyListHandle });
    expect(partyListHandle.doc().parties).toEqual({ [partyId]: true });
  });

  test("finishes once the balances are calculated", async () => {
    const { repo } = createMockRepo();
    let finishBalances!: (isReady: boolean) => void;

    const balances = new Promise<boolean>((resolve) => {
      finishBalances = resolve;
    });

    const recalculate = vi.spyOn(appWorker, "recalculateBalances").mockReturnValue(balances);
    const onFinish = vi.fn<(partyId: Party["id"]) => void>();

    const finished = createPartyFromMigrationData({
      repo,
      data: createMigrationData({}, { expenses: [createLunch()] }),
      partyListHandle: createPartyList(repo),
    }).then(onFinish);

    await vi.waitFor(() => expect(recalculate).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onFinish).not.toHaveBeenCalled();

    finishBalances(true);
    await finished;
    expect(onFinish).toHaveBeenCalledOnce();
  });

  test("leaves the profile alone when the import fails", async () => {
    const { repo } = createMockRepo();
    const partyListHandle = createPartyList(repo);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new Error("offline")));

    await expect(
      createPartyFromMigrationData({
        repo,
        data: createMigrationData({}, { photos: [{ id: "a", url: "https://example.com/a.jpg" }] }),
        importAttachments: true,
        partyListHandle,
      }),
    ).rejects.toThrow("offline");
    expect(partyListHandle.doc().parties).toEqual({});
  });

  test("rejects an expense write failure instead of leaving the import pending", async () => {
    const { repo } = createMockRepo();

    await expect(
      createPartyFromMigrationData({
        repo,
        data: createMigrationData(
          {},
          {
            expenses: [
              {
                name: "Invalid date",
                paidAt: "invalid",
                paidBy: {},
                shares: {},
                photos: [],
              },
            ],
          },
        ),
      }),
    ).rejects.toThrow("Error importing expense Invalid date:");
  });
});

test("persists original currency metadata through a real Automerge import", async () => {
  i18n.load("en", {});
  i18n.activate("en");
  const repo = new Repo({ network: [] });

  try {
    const partyId = await createPartyFromMigrationData({
      repo,
      data: createMigrationData(
        { participants: { alice: { id: "alice", name: "Alice" } } },
        {
          expenses: [
            {
              name: "Dinner",
              paidAt: "2026-01-01T00:00:00.000Z",
              paidBy: { alice: 9000 },
              shares: { alice: { type: "divide", value: 1, originalAmount: 10000 } },
              photos: [],
              originalAmount: { amount: 10000, currency: "USD" },
              exchangeRate: 0.9,
            },
          ],
        },
      ),
    });

    const party = (await repo.find<Party>(partyId)).doc();
    const chunk = (await repo.find<PartyExpenseChunk>(party.chunkRefs[0]!.chunkId)).doc();
    expect(chunk.expenses[0]).toMatchObject({
      paidBy: { alice: 9000 },
      shares: { alice: { type: "divide", value: 1, originalAmount: 10000 } },
      originalAmount: { amount: 10000, currency: "USD" },
      exchangeRate: 0.9,
    });
  } finally {
    await repo.shutdown();
  }
});

test("persists Tricount settlement transferKind and omits it on non-transfer or legacy transfers through a real Automerge import", async () => {
  i18n.load("en", {});
  i18n.activate("en");
  const repo = new Repo({ network: [] });

  try {
    const tricountPayload: TricountResponse = {
      Response: [
        {
          Registry: {
            id: 1,
            title: "Trip",
            description: null,
            currency: "EUR",
            memberships: [
              { RegistryMembershipNonUser: { id: 1, alias: { display_name: "Alice" } } },
              { RegistryMembershipNonUser: { id: 2, alias: { display_name: "Alice" } } },
            ],
            all_registry_entry: [
              {
                RegistryEntry: {
                  id: 10,
                  amount: { currency: "EUR", value: "-20.00" },
                  description: "Dinner",
                  date: "2026-01-01 12:00:00.000000",
                  type_transaction: "NORMAL",
                  membership_owned: {
                    RegistryMembershipNonUser: { id: 1, alias: { display_name: "Alice" } },
                  },
                  allocations: [
                    {
                      amount: { currency: "EUR", value: "-10.00" },
                      membership: {
                        RegistryMembershipNonUser: { id: 1, alias: { display_name: "Alice" } },
                      },
                      type: "RATIO",
                      share_ratio: 1,
                    },
                    {
                      amount: { currency: "EUR", value: "-10.00" },
                      membership: {
                        RegistryMembershipNonUser: { id: 2, alias: { display_name: "Alice" } },
                      },
                      type: "RATIO",
                      share_ratio: 1,
                    },
                  ],
                  attachment: [],
                  category: "UNCATEGORIZED",
                },
              },
              {
                RegistryEntry: {
                  id: 11,
                  amount: { currency: "EUR", value: "-10.00" },
                  description: "Reimbursement",
                  date: "2026-01-02 12:00:00.000000",
                  type_transaction: "BALANCE",
                  membership_owned: {
                    RegistryMembershipNonUser: { id: 2, alias: { display_name: "Alice" } },
                  },
                  allocations: [
                    {
                      amount: { currency: "EUR", value: "-10.00" },
                      membership: {
                        RegistryMembershipNonUser: { id: 1, alias: { display_name: "Alice" } },
                      },
                      type: "AMOUNT",
                    },
                  ],
                  attachment: [],
                  category: "UNCATEGORIZED",
                },
              },
            ],
          },
          Token: { token: "token" },
          UserPerson: { id: 1 },
        },
      ],
    };

    const parsed = migrationDataSchema.parse(parseTricountData(tricountPayload));

    // Also verify legacy migration payloads that carry isTransfer: true without transferKind.
    parsed.expenses.push({
      name: "Legacy transfer",
      paidAt: "2026-01-03T12:00:00.000Z",
      paidBy: { TCM_2: 500 },
      shares: { TCM_1: { type: "divide", value: 1 } },
      photos: [],
      isTransfer: true,
    });

    const partyId = await createPartyFromMigrationData({
      repo,
      data: parsed,
    });

    const party = (await repo.find<Party>(partyId)).doc();
    const chunk = (await repo.find<PartyExpenseChunk>(party.chunkRefs[0]!.chunkId)).doc();

    const dinner = chunk.expenses.find((expense) => expense.name === "Dinner")!;
    const reimbursement = chunk.expenses.find((expense) => expense.name === "Reimbursement")!;
    const legacyTransfer = chunk.expenses.find((expense) => expense.name === "Legacy transfer")!;

    expect(party.participants.TCM_1?.name).toBe("Alice");
    expect(party.participants.TCM_2?.name).toBe("Alice (2)");
    expect(dinner.paidBy).toEqual({ TCM_1: 2000 });
    expect(dinner.shares).toEqual({
      TCM_1: { type: "divide", value: 1 },
      TCM_2: { type: "divide", value: 1 },
    });
    expect(reimbursement.paidBy).toEqual({ TCM_2: 1000 });
    expect(reimbursement.shares).toEqual({ TCM_1: { type: "exact", value: 1000 } });

    expect(dinner.isTransfer).toBe(false);
    expect(Object.hasOwn(dinner, "transferKind")).toBe(false);
    expect(dinner.__hash).toBe(calculateExpenseHash(dinner));

    expect(reimbursement.isTransfer).toBe(true);
    expect(reimbursement.transferKind).toBe("settlement");
    expect(reimbursement.__hash).toBe(calculateExpenseHash(reimbursement));

    expect(legacyTransfer.isTransfer).toBe(true);
    expect(Object.hasOwn(legacyTransfer, "transferKind")).toBe(false);
    expect(legacyTransfer.__hash).toBe(calculateExpenseHash(legacyTransfer));

    const handle = await repo.find<Party>(partyId);
    const helpers = getPartyHelpers(repo, handle, { skipTimeline: true });

    const namesakes = () =>
      getDuplicateParticipantNumbers(Object.values(handle.doc().participants));

    expect(namesakes().size).toBe(2);
    await helpers.updateParticipants({ updated: { TCM_2: { isArchived: true } } });
    expect(namesakes().size).toBe(0);
    await helpers.updateParticipants({ updated: { TCM_2: { isArchived: false } } });
    expect(namesakes().size).toBe(2);
    await helpers.updateParticipants({ updated: { TCM_2: { name: "Alice Smith" } } });
    expect(handle.doc().participants.TCM_2?.importedAlias).toBeUndefined();
    expect(namesakes().size).toBe(0);
  } finally {
    await repo.shutdown();
  }
});

test.each([
  {
    label: "omitted isTransfer",
    invalidExpense: {
      name: "Invalid tagged transfer",
      paidAt: "2026-01-02T00:00:00.000Z",
      paidBy: { alice: 2500 },
      shares: { bob: { type: "divide" as const, value: 1 } },
      photos: [],
      transferKind: "settlement" as const,
    },
    expectedError: "transferKind requires isTransfer to be true",
  },
  {
    label: "isTransfer false",
    invalidExpense: {
      name: "Invalid tagged transfer",
      paidAt: "2026-01-02T00:00:00.000Z",
      paidBy: { alice: 2500 },
      shares: { bob: { type: "divide" as const, value: 1 } },
      photos: [],
      isTransfer: false,
      transferKind: "settlement" as const,
    },
    expectedError: "transferKind requires isTransfer to be true",
  },
  {
    label: "unsupported transferKind",
    invalidExpense: {
      name: "Unsupported tagged transfer",
      paidAt: "2026-01-02T00:00:00.000Z",
      paidBy: { alice: 2500 },
      shares: { bob: { type: "divide" as const, value: 1 } },
      photos: [],
      isTransfer: true,
      // SAFETY: Deliberately passing an unsupported runtime value to verify direct-import validation.
      transferKind: "unsupported" as MigrationData["expenses"][number]["transferKind"],
    },
    expectedError: "Unsupported transferKind",
  },
])(
  "rejects direct migration data with $label before creating documents or fetching attachments",
  async ({ invalidExpense, expectedError }) => {
    i18n.load("en", {});
    i18n.activate("en");
    const mockRepo = createMockRepo();
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchSpy);

    try {
      await expect(
        createPartyFromMigrationData({
          repo: mockRepo.repo,
          importAttachments: true,
          data: createMigrationData(
            {
              participants: {
                alice: { id: "alice", name: "Alice" },
                bob: { id: "bob", name: "Bob" },
              },
            },
            {
              expenses: [
                {
                  name: "Valid first expense",
                  paidAt: "2026-01-01T00:00:00.000Z",
                  paidBy: { alice: 1000 },
                  shares: { bob: { type: "divide", value: 1 } },
                  photos: [],
                },
                invalidExpense,
              ],
              photos: [{ id: "receipt", url: "https://example.com/receipt.jpg" }],
            },
          ),
        }),
      ).rejects.toThrow(expectedError);

      expect(mockRepo.create).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      await Promise.all(testRepos.splice(0).map((repo) => repo.shutdown()));
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  },
);
