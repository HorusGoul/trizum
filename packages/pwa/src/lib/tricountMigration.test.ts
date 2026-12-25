import type { LogRecord } from "@trizum/logging";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import {
  calculateBalancesByParticipant,
  getExpenseUnitShares,
  type Expense,
} from "#src/models/expense.ts";
import type { Party } from "#src/models/party.ts";
import { getDuplicateParticipantNumbers } from "./participantNames.ts";
import { migrationDataSchema } from "./api/migrationContract.ts";
import { parseTricountData, type TricountResponse } from "./tricountMigration.ts";

const warningRecords = vi.hoisted(
  (): Array<{
    message: string;
    properties?: LogRecord["properties"];
  }> => [],
);

import { capturePwaLogs } from "./testing/captureLogs.ts";

let stopLogging: () => void;

beforeEach(() => {
  stopLogging = capturePwaLogs((record) => {
    if (record.level === "warning")
      warningRecords.push({ message: String(record.rawMessage), properties: record.properties });
  });
});

describe("parseTricountData", () => {
  test("numbers repeated names by membership ID regardless of response order", () => {
    const memberships = [
      createMembership(3, "Alex"),
      createMembership(1, "Alex"),
      createMembership(2, "Alex"),
    ];

    const expected = {
      TCM_1: { id: "TCM_1", name: "Alex" },
      TCM_2: { id: "TCM_2", name: "Alex (2)", importedAlias: "Alex" },
      TCM_3: { id: "TCM_3", name: "Alex (3)", importedAlias: "Alex" },
    };

    for (const order of [memberships, memberships.slice().reverse()]) {
      const data = createTricountResponse({ memberships: order, entries: [] });

      expect(parseTricountData(data).party.participants).toStrictEqual(expected);
    }
  });

  test("reserves existing names and matches ID-less transactions by the original alias", () => {
    const data = createTricountResponse({
      memberships: [
        createMembership(1, "José"),
        createMembership(2, "  JOSE  "),
        createMembership(3, "Jose (2)"),
      ],
      entries: [
        createEntry({
          id: 1,
          amount: "12.00",
          description: "Lunch",
          paidBy: "  JOSE  ",
          allocations: [createAmountAllocation("Jose (2)", "12.00")],
        }),
      ],
    });

    const { participants } = parseTricountData(data).party;
    const numbers = getDuplicateParticipantNumbers(Object.values(participants));

    expect([...numbers.keys()].sort()).toEqual(["TCM_1", "TCM_2"]);
    expect(getBalancesByParticipantName(data)).toStrictEqual({
      José: 0,
      "JOSE (3)": 1200,
      "Jose (2)": -1200,
    });
  });

  test("fits the suffix into the participant name limit without splitting an emoji", () => {
    const prefix = "A".repeat(45);
    const name = `${prefix}🌙Sam`;

    const data = createTricountResponse({
      memberships: [createMembership(1, name), createMembership(2, name)],
      entries: [],
    });

    expect(parseTricountData(data).party.participants).toStrictEqual({
      TCM_1: { id: "TCM_1", name },
      TCM_2: { id: "TCM_2", name: `${prefix} (2)`, importedAlias: name },
    });
  });

  test.each(["0.9", undefined])(
    "preserves foreign-currency metadata with rate %s without converting totals or exact shares again",
    (rate) => {
      const entry = createEntry({
        id: 900,
        amount: "-90",
        description: "Abroad",
        paidBy: "Alice",
        allocations: [createAmountAllocation("Alice", "-90")],
      });

      entry.amount_local = { currency: "USD", value: "-100" };
      entry.exchange_rate = rate;

      const data = createTricountResponse({
        memberships: [createMembership(1, "Alice")],
        entries: [entry],
      });

      const expense = parseTricountData(data).expenses[0]!;
      expect(expense).toMatchObject({
        paidBy: { TCM_1: 9000 },
        shares: { TCM_1: { type: "exact", value: 9000 } },
        originalAmount: { amount: 10000, currency: "USD" },
        exchangeRate: 0.9,
      });
    },
  );

  afterEach(() => {
    warningRecords.length = 0;
    stopLogging();
  });

  test("preserves Tricount ratio allocations as divide part counts", () => {
    const data = createTricountResponse({
      title: "Issue 162",
      memberships: [createMembership(1, "Mario"), createMembership(2, "Horus")],
      entries: [
        createEntry({
          id: 100,
          amount: "49.45",
          description: "por partes",
          paidBy: "Mario",
          allocations: [
            createRatioAllocation("Horus", "28.26", 4),
            createRatioAllocation("Mario", "21.19", 3),
          ],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const expense = migrationData.expenses[0]!;
    const horusId = getParticipantIdByName(migrationData.party.participants, "Horus");
    const marioId = getParticipantIdByName(migrationData.party.participants, "Mario");

    expect(expense.name).toBe("por partes");
    expect(expense.paidBy).toStrictEqual({ [marioId]: 4945 });
    expect(expense.shares[horusId]).toStrictEqual({ type: "divide", value: 4 });
    expect(expense.shares[marioId]).toStrictEqual({ type: "divide", value: 3 });

    expect(getExpenseUnitShares(expense)).toStrictEqual({
      [horusId]: 2826,
      [marioId]: 2119,
    });
  });

  test("defaults ratio allocations without explicit share ratios to one part each", () => {
    const data = createTricountResponse({
      memberships: [
        createMembership(1, "Alice"),
        createMembership(2, "Bob"),
        createMembership(3, "Cora"),
      ],
      entries: [
        createEntry({
          id: 101,
          amount: "12.00",
          description: "shared lunch",
          paidBy: "Alice",
          allocations: [
            createRatioAllocation("Alice", "4.00"),
            createRatioAllocation("Bob", "4.00"),
            createRatioAllocation("Cora", "4.00"),
          ],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const expense = migrationData.expenses[0]!;
    const aliceId = getParticipantIdByName(migrationData.party.participants, "Alice");
    const bobId = getParticipantIdByName(migrationData.party.participants, "Bob");
    const coraId = getParticipantIdByName(migrationData.party.participants, "Cora");

    expect([aliceId, bobId, coraId]).toStrictEqual(["TCM_1", "TCM_2", "TCM_3"]);
    expect(expense.shares).toStrictEqual({
      [aliceId]: { type: "divide", value: 1 },
      [bobId]: { type: "divide", value: 1 },
      [coraId]: { type: "divide", value: 1 },
    });
    expect(getExpenseUnitShares(expense)).toStrictEqual({
      [aliceId]: 400,
      [bobId]: 400,
      [coraId]: 400,
    });
  });

  test("preserves mixed exact amount and ratio allocations on one expense", () => {
    const data = createTricountResponse({
      memberships: [
        createMembership(1, "Alice"),
        createMembership(2, "Bob"),
        createMembership(3, "Cora"),
      ],
      entries: [
        createEntry({
          id: 102,
          amount: "40.00",
          description: "groceries",
          paidBy: "Alice",
          allocations: [
            createAmountAllocation("Alice", "10.00"),
            createRatioAllocation("Bob", "10.00", 1),
            createRatioAllocation("Cora", "20.00", 2),
          ],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const expense = migrationData.expenses[0]!;
    const aliceId = getParticipantIdByName(migrationData.party.participants, "Alice");
    const bobId = getParticipantIdByName(migrationData.party.participants, "Bob");
    const coraId = getParticipantIdByName(migrationData.party.participants, "Cora");

    expect(expense.paidBy).toStrictEqual({ [aliceId]: 4000 });
    expect(expense.shares).toStrictEqual({
      [aliceId]: { type: "exact", value: 1000 },
      [bobId]: { type: "divide", value: 1 },
      [coraId]: { type: "divide", value: 2 },
    });
    expect(getExpenseUnitShares(expense)).toStrictEqual({
      [aliceId]: 1000,
      [bobId]: 1000,
      [coraId]: 2000,
    });
  });

  test("excludes zero-value amount allocations from shares", () => {
    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createEntry({
          id: 103,
          amount: "12.00",
          description: "tickets",
          paidBy: "Alice",
          allocations: [
            createAmountAllocation("Alice", "0.00"),
            createAmountAllocation("Bob", "12.00"),
          ],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const expense = migrationData.expenses[0]!;
    const aliceId = getParticipantIdByName(migrationData.party.participants, "Alice");
    const bobId = getParticipantIdByName(migrationData.party.participants, "Bob");

    expect(expense.shares).not.toHaveProperty(aliceId);
    expect(expense.shares).toStrictEqual({
      [bobId]: { type: "exact", value: 1200 },
    });
  });

  test("marks balance transactions as settlement transfers and omits transferKind on regular expenses", () => {
    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createEntry({
          id: 103,
          amount: "-10.00",
          description: "coffee",
          paidBy: "Alice",
          typeTransaction: "NORMAL",
          allocations: [createAmountAllocation("Bob", "-10.00")],
        }),
        createEntry({
          id: 104,
          amount: "-25.50",
          description: "settlement",
          paidBy: "Bob",
          typeTransaction: "BALANCE",
          allocations: [createAmountAllocation("Alice", "-25.50")],
        }),
      ],
    });

    const migrationData = migrationDataSchema.parse(parseTricountData(data));
    const [regularExpense, settlementExpense] = migrationData.expenses;
    const aliceId = getParticipantIdByName(migrationData.party.participants, "Alice");
    const bobId = getParticipantIdByName(migrationData.party.participants, "Bob");

    expect(regularExpense!.isTransfer).toBe(false);
    expect(Object.hasOwn(regularExpense!, "transferKind")).toBe(false);

    expect(settlementExpense!.isTransfer).toBe(true);
    expect(settlementExpense!.transferKind).toBe("settlement");
    expect(settlementExpense!.paidBy).toStrictEqual({ [bobId]: 2550 });
    expect(settlementExpense!.shares).toStrictEqual({
      [aliceId]: { type: "exact", value: 2550 },
    });
  });

  test("imports income as each other person's part paid for the recipient", () => {
    const url = "https://img.example.test/refund.jpg";

    const data = createTricountResponse({
      memberships: [
        createMembership(1, "Alice"),
        createMembership(2, "Bob"),
        createMembership(3, "Cora"),
      ],
      entries: [
        createEntry({
          id: 1,
          amount: "-100.00",
          description: "Hotel",
          paidBy: "Alice",
          typeTransaction: "NORMAL",
          allocations: [
            createRatioAllocation("Alice", "-33.34"),
            createRatioAllocation("Bob", "-33.33"),
            createRatioAllocation("Cora", "-33.33"),
          ],
        }),
        createEntry({
          id: 2,
          amount: "60.00",
          description: "Hotel",
          paidBy: "Alice",
          typeTransaction: "INCOME",
          allocations: [
            createRatioAllocation("Alice", "20.00"),
            createRatioAllocation("Bob", "20.00"),
            createAmountAllocation("Cora", "20.00"),
          ],
          attachment: [createAttachment([url])],
        }),
      ],
    });

    const { expenses, photos } = migrationDataSchema.parse(parseTricountData(data));

    const repayment = {
      name: "Hotel (income)",
      paidAt: "2024-10-01T00:00:00.000Z",
      shares: { TCM_1: { type: "divide", value: 1 } },
      photos: [photos[0]!.id],
      isTransfer: false,
    };

    expect(expenses.slice(1)).toStrictEqual([
      { ...repayment, paidBy: { TCM_3: 2000 } },
      { ...repayment, paidBy: { TCM_2: 2000 } },
    ]);
    expect(getBalancesByParticipantName(data)).toStrictEqual({
      Alice: 2666,
      Bob: -1333,
      Cora: -1333,
    });
  });

  test("imports income for someone else and skips income that only concerns the recipient", () => {
    const createIncome = (id: number, allocations: TricountAllocation[]) =>
      createEntry({
        id,
        amount: "10.00",
        description: "Deposit",
        paidBy: "Alice",
        typeTransaction: "INCOME",
        allocations,
      });

    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createIncome(1, [
          createAmountAllocation("Alice", "0.00"),
          createRatioAllocation("Bob", "10.00"),
        ]),
        createIncome(2, [
          createRatioAllocation("Alice", "10.00"),
          createAmountAllocation("Bob", "0.00"),
        ]),
      ],
    });

    expect(parseTricountData(data).expenses).toHaveLength(1);
    expect(getBalancesByParticipantName(data)).toStrictEqual({ Alice: -1000, Bob: 1000 });
  });

  test("keeps the original currency of each part of a foreign income", () => {
    const allocation = createRatioAllocation("Bob", "45.00");
    allocation.amount_local = { currency: "USD", value: "50.00" };

    const entry = createEntry({
      id: 1,
      amount: "90.00",
      description: "Refund",
      paidBy: "Alice",
      typeTransaction: "INCOME",
      allocations: [createRatioAllocation("Alice", "45.00"), allocation],
    });

    entry.amount_local = { currency: "USD", value: "100.00" };
    entry.exchange_rate = "0.9";

    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [entry],
    });

    expect(migrationDataSchema.parse(parseTricountData(data)).expenses).toMatchObject([
      {
        paidBy: { TCM_2: 4500 },
        originalAmount: { amount: 5000, currency: "USD" },
        exchangeRate: 0.9,
      },
    ]);
  });

  test("lists only photos used by an imported entry", () => {
    const sharedUrl = "https://img.example.test/shared.jpg";
    const skippedUrl = "https://img.example.test/skipped.jpg";

    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createEntry({
          id: 1,
          amount: "10.00",
          description: "Skipped income",
          paidBy: "Alice",
          typeTransaction: "INCOME",
          allocations: [createRatioAllocation("Alice", "10.00")],
          attachment: [createAttachment([skippedUrl]), createAttachment([sharedUrl])],
        }),
        createEntry({
          id: 2,
          amount: "-10.00",
          description: "Dinner",
          paidBy: "Alice",
          allocations: [createRatioAllocation("Bob", "-10.00")],
          attachment: [createAttachment([sharedUrl])],
        }),
      ],
    });

    const { expenses, photos } = parseTricountData(data);

    expect(expenses).toHaveLength(1);
    expect(photos.map((photo) => photo.url)).toStrictEqual([sharedUrl]);
    expect(expenses[0]!.photos).toStrictEqual([photos[0]!.id]);
  });

  test.each([
    [41, 41],
    [42, 41],
  ])("fits the income suffix in the title limit for %d characters", (length, kept) => {
    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createEntry({
          id: 1,
          amount: "10.00",
          description: "A".repeat(length),
          paidBy: "Alice",
          typeTransaction: "INCOME",
          allocations: [createRatioAllocation("Bob", "10.00")],
        }),
      ],
    });

    expect(parseTricountData(data).expenses[0]!.name).toBe(`${"A".repeat(kept)} (income)`);
  });

  test("deduplicates attachment URLs and maps photo IDs back to each expense", () => {
    const sharedUrl = "https://img.example.test/shared.jpg";
    const secondUrl = "https://img.example.test/second.jpg";

    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createEntry({
          id: 105,
          amount: "10.00",
          description: "museum",
          paidBy: "Alice",
          allocations: [createAmountAllocation("Bob", "10.00")],
          attachment: [createAttachment(), createAttachment([]), createAttachment([sharedUrl])],
        }),
        createEntry({
          id: 106,
          amount: "5.00",
          description: "coffee",
          paidBy: "Bob",
          allocations: [createAmountAllocation("Alice", "5.00")],
          attachment: [createAttachment([sharedUrl]), createAttachment([secondUrl])],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const [firstExpense, secondExpense] = migrationData.expenses;
    const sharedPhoto = migrationData.photos.find((photo) => photo.url === sharedUrl);
    const secondPhoto = migrationData.photos.find((photo) => photo.url === secondUrl);

    expect(migrationData.photos).toHaveLength(2);
    expect(migrationData.photos.map((photo) => photo.id)).toStrictEqual(["TCA_1", "TCA_2"]);
    expect(sharedPhoto).toBeDefined();
    expect(secondPhoto).toBeDefined();
    expect(firstExpense!.photos).toStrictEqual([sharedPhoto!.id]);
    expect(secondExpense!.photos).toStrictEqual([sharedPhoto!.id, secondPhoto!.id]);
  });

  test("keeps balances stable when Tricount returns allocations in a different order", () => {
    const memberships = [createMembership(1, "Alice"), createMembership(2, "Bob")];

    const data = createTricountResponse({
      memberships,
      entries: [
        createEntry({
          id: 109,
          amount: "0.05",
          description: "rounding",
          paidBy: "Alice",
          allocations: [
            createRatioAllocation("Alice", "0.03"),
            createRatioAllocation("Bob", "0.02"),
          ],
        }),
      ],
    });

    const dataWithReversedAllocations = createTricountResponse({
      memberships: memberships.slice().reverse(),
      entries: [
        createEntry({
          id: 109,
          amount: "0.05",
          description: "rounding",
          paidBy: "Alice",
          allocations: [
            createRatioAllocation("Bob", "0.02"),
            createRatioAllocation("Alice", "0.03"),
          ],
        }),
      ],
    });

    expect(getBalancesByParticipantName(data)).toStrictEqual({
      Alice: 2,
      Bob: -2,
    });
    expect(getBalancesByParticipantName(dataWithReversedAllocations)).toStrictEqual(
      getBalancesByParticipantName(data),
    );
  });

  test("uses a total source-aware order for ratio allocation rounding", () => {
    const memberships = [
      createMembership(1, "Alice"),
      createMembership(2, "Bob"),
      createMembership(3, "Cora"),
    ];

    const data = createTricountResponse({
      memberships: memberships.slice().reverse(),
      entries: [
        createEntry({
          id: 110,
          amount: "0.02",
          description: "transitive rounding",
          paidBy: "Alice",
          allocations: [
            createRatioAllocation("Cora", "0.01", 3),
            createRatioAllocation("Bob", "0.00", 1),
            createRatioAllocation("Alice", "0.01", 1),
          ],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const expense = migrationData.expenses[0]!;
    const aliceId = getParticipantIdByName(migrationData.party.participants, "Alice");
    const bobId = getParticipantIdByName(migrationData.party.participants, "Bob");
    const coraId = getParticipantIdByName(migrationData.party.participants, "Cora");

    expect(Object.keys(expense.shares)).toStrictEqual([aliceId, bobId, coraId]);
    expect(getExpenseUnitShares(expense)).toStrictEqual({
      [aliceId]: 1,
      [bobId]: 0,
      [coraId]: 1,
    });
  });

  test("keeps mixed exact and ratio allocation ordering transitive", () => {
    const memberships = [
      createMembership(1, "Alice"),
      createMembership(2, "Bob"),
      createMembership(3, "Cora"),
    ];

    const data = createTricountResponse({
      memberships,
      entries: [
        createEntry({
          id: 111,
          amount: "0.06",
          description: "mixed rounding",
          paidBy: "Alice",
          allocations: [
            createRatioAllocation("Cora", "0.02"),
            createAmountAllocation("Bob", "0.01"),
            createRatioAllocation("Alice", "0.03"),
          ],
        }),
      ],
    });

    const dataWithReversedAllocations = createTricountResponse({
      memberships: memberships.slice().reverse(),
      entries: [
        createEntry({
          id: 111,
          amount: "0.06",
          description: "mixed rounding",
          paidBy: "Alice",
          allocations: [
            createRatioAllocation("Alice", "0.03"),
            createAmountAllocation("Bob", "0.01"),
            createRatioAllocation("Cora", "0.02"),
          ],
        }),
      ],
    });

    expect(getBalancesByParticipantName(data)).toStrictEqual({
      Alice: 3,
      Bob: -1,
      Cora: -2,
    });
    expect(getBalancesByParticipantName(dataWithReversedAllocations)).toStrictEqual(
      getBalancesByParticipantName(data),
    );
  });

  test("warns and skips entries with missing payer or allocation participants", () => {
    const data = createTricountResponse({
      memberships: [createMembership(1, "Alice"), createMembership(2, "Bob")],
      entries: [
        createEntry({
          id: 107,
          amount: "10.00",
          description: "unknown payer",
          paidBy: "Charlie",
          allocations: [createAmountAllocation("Alice", "10.00")],
        }),
        createEntry({
          id: 108,
          amount: "8.00",
          description: "unknown participant",
          paidBy: "Alice",
          allocations: [
            createAmountAllocation("Dana", "3.00"),
            createAmountAllocation("Bob", "5.00"),
          ],
        }),
      ],
    });

    const migrationData = parseTricountData(data);
    const bobId = getParticipantIdByName(migrationData.party.participants, "Bob");

    expect(migrationData.expenses).toHaveLength(1);
    expect(migrationData.expenses[0]!.name).toBe("unknown participant");
    expect(migrationData.expenses[0]!.shares).toStrictEqual({
      [bobId]: { type: "exact", value: 500 },
    });
    expect(warningRecords).toStrictEqual([
      {
        message: "Could not find participant ID for payer {paidByName}",
        properties: { paidByName: "Charlie" },
      },
      {
        message: "Could not find participant ID for participant {participantName}",
        properties: { participantName: "Dana" },
      },
    ]);
  });
});

function getBalancesByParticipantName(data: TricountResponse): Record<string, number> {
  const migrationData = parseTricountData(data);

  const expenses: Expense[] = migrationData.expenses.map((expense, index) => ({
    id: `expense-${index}`,
    name: expense.name,
    paidAt: new Date(expense.paidAt),
    paidBy: expense.paidBy,
    shares: expense.shares,
    photos: [],
    isTransfer: expense.isTransfer,
    __hash: "",
  }));

  // SAFETY: The migration produced this participant map using the same participant fields consumed by balance calculation.
  const balances = calculateBalancesByParticipant(
    expenses,
    migrationData.party.participants as Party["participants"],
  );

  return Object.fromEntries(
    Object.values(balances).map((balance) => {
      const participant = migrationData.party.participants[balance.participantId];

      if (!participant) {
        throw new Error(`Expected participant ${balance.participantId} to exist`);
      }

      return [participant.name, balance.stats.balance];
    }),
  );
}

function getParticipantIdByName(
  participants: TricountResponseMigrationParticipants,
  name: string,
): string {
  const participantEntry = Object.entries(participants).find(
    ([, participant]) => participant.name === name,
  );

  if (!participantEntry) {
    throw new Error(`Expected participant ${name} to exist`);
  }

  return participantEntry[0];
}

type TricountResponseMigrationParticipants = ReturnType<
  typeof parseTricountData
>["party"]["participants"];

type TricountRegistry = TricountResponse["Response"][number]["Registry"];

type TricountMembership = TricountRegistry["memberships"][number];

type TricountEntry = TricountRegistry["all_registry_entry"][number]["RegistryEntry"];

type TricountAllocation = TricountEntry["allocations"][number];

type TricountAttachment = TricountEntry["attachment"][number];

function createTricountResponse({
  title = "Tricount import fixture",
  description = null,
  currency = "EUR",
  memberships,
  entries,
}: {
  title?: string;
  description?: string | null;
  currency?: string;
  memberships: TricountMembership[];
  entries: TricountEntry[];
}): TricountResponse {
  return {
    Response: [
      {
        Registry: {
          id: 1,
          title,
          description,
          currency,
          memberships,
          all_registry_entry: entries.map((entry) => ({ RegistryEntry: entry })),
        },
        Token: {
          token: "token",
        },
        UserPerson: {
          id: 1,
        },
      },
    ],
  };
}

function createEntry({
  id,
  amount,
  description,
  paidBy,
  allocations,
  typeTransaction = "EXPENSE",
  attachment = [],
  date = "2024-10-01",
  category = "general",
}: {
  id: number;
  amount: string;
  description: string;
  paidBy: string;
  allocations: TricountAllocation[];
  typeTransaction?: string;
  attachment?: TricountAttachment[];
  date?: string;
  category?: string;
}): TricountEntry {
  return {
    id,
    amount: {
      currency: "EUR",
      value: amount,
    },
    description,
    date,
    type_transaction: typeTransaction,
    membership_owned: {
      RegistryMembershipNonUser: {
        alias: {
          display_name: paidBy,
        },
      },
    },
    allocations,
    attachment,
    category,
  };
}

function createMembership(id: number, name: string): TricountMembership {
  return {
    RegistryMembershipNonUser: {
      id,
      alias: {
        display_name: name,
      },
    },
  };
}

function createAmountAllocation(name: string, value: string): TricountAllocation {
  return createAllocation(name, value, "AMOUNT");
}

function createRatioAllocation(
  name: string,
  value: string,
  shareRatio?: number,
): TricountAllocation {
  const allocation = createAllocation(name, value, "RATIO");

  if (shareRatio !== undefined) {
    allocation.share_ratio = shareRatio;
  }

  return allocation;
}

function createAllocation(
  name: string,
  value: string,
  type: TricountAllocation["type"],
): TricountAllocation {
  return {
    amount: {
      currency: "EUR",
      value,
    },
    membership: {
      RegistryMembershipNonUser: {
        alias: {
          display_name: name,
        },
      },
    },
    type,
  };
}

function createAttachment(urls?: string[]): TricountAttachment {
  return {
    urls: urls?.map((url) => ({ url })),
  };
}
