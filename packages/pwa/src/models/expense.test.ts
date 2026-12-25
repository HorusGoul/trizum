import * as Automerge from "@automerge/automerge";
import { describe, test, expect } from "vite-plus/test";
import {
  applyExpenseDiff,
  calculateBalancesByParticipant,
  calculateExpenseHash,
  createExpenseId,
  createSettlementExpense,
  exportIntoInput,
  findExpenseById,
  getExpenseTransferFields,
  getImpactOnBalanceForUser,
  getExpenseUnitShares,
  type Expense,
  type ExpenseShare,
} from "./expense";
import type { ExpenseInput, ExpenseUser } from "#src/lib/expenses.js";

describe("exportIntoInput(Expense): ExpenseInput[]", () => {
  test("single exact", () => {
    const expense = createExpense({
      paidBy: {
        "1": 50,
      },
      shares: {
        "1": { type: "exact", value: 10 },
        "2": { type: "exact", value: 25 },
        "3": { type: "exact", value: 15 },
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "1",
        paidFor: {
          "1": 10,
          "2": 25,
          "3": 15,
        },
        expense: 50,
      },
    ];

    expect(result).toStrictEqual(expected);
  });
  test("single divide", () => {
    const expense = createExpense({
      paidBy: {
        "1": 100,
      },
      shares: {
        "1": { type: "divide", value: 1 },
        "2": { type: "divide", value: 1 },
        "3": { type: "divide", value: 2 },
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "1",
        paidFor: {
          "1": 25,
          "2": 25,
          "3": 50,
        },
        expense: 100,
      },
    ];

    expect(result).toStrictEqual(expected);
  });
  test("single exact + divide", () => {
    const expense = createExpense({
      paidBy: {
        "1": 40,
      },
      shares: {
        "1": { type: "exact", value: 10 },
        "2": { type: "divide", value: 1 },
        "3": { type: "divide", value: 2 },
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "1",
        paidFor: {
          "1": 10,
          "2": 10,
          "3": 20,
        },
        expense: 40,
      },
    ];

    expect(result).toStrictEqual(expected);
  });
  test("multiple exact", () => {
    const expense = createExpense({
      paidBy: {
        "1": 40,
        "2": 20,
      },
      shares: {
        "1": { type: "exact", value: 21 },
        "2": { type: "exact", value: 9 },
        "3": { type: "exact", value: 30 },
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "1",
        paidFor: {
          "1": 14,
          "2": 6,
          "3": 20,
        },
        expense: 40,
      },
      {
        version: 1,
        paidBy: "2",
        paidFor: {
          "1": 7,
          "2": 3,
          "3": 10,
        },
        expense: 20,
      },
    ];

    expect(result).toStrictEqual(expected);
  });
  test("multiple divide", () => {
    const expense = createExpense({
      paidBy: {
        "1": 40,
        "2": 20,
      },
      shares: {
        "1": { type: "divide", value: 1 },
        "2": { type: "divide", value: 1 },
        "3": { type: "divide", value: 2 },
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "1",
        paidFor: {
          "1": 10,
          "2": 10,
          "3": 20,
        },
        expense: 40,
      },
      {
        version: 1,
        paidBy: "2",
        paidFor: {
          "1": 5,
          "2": 5,
          "3": 10,
        },
        expense: 20,
      },
    ];

    expect(result).toStrictEqual(expected);
  });
  test("multiple exact + divide", () => {
    const expense = createExpense({
      paidBy: {
        "1": 40,
        "2": 20,
      },
      shares: {
        "1": { type: "exact", value: 6 },
        "2": { type: "divide", value: 1 },
        "3": { type: "divide", value: 2 },
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "1",
        paidFor: {
          "1": 4,
          "2": 12,
          "3": 24,
        },
        expense: 40,
      },
      {
        version: 1,
        paidBy: "2",
        paidFor: {
          "1": 2,
          "2": 6,
          "3": 12,
        },
        expense: 20,
      },
    ];

    expect(result).toStrictEqual(expected);
  });

  test("should handle rounding errors correctly", () => {
    const expense = createExpense({
      paidBy: {
        user1: 1000, // user1 paid 10.00 euros
      },
      shares: {
        user1: { type: "exact", value: 800 }, // user1 pays 800 = 8.00
        user2: { type: "divide", value: 1 }, // user2 pays 1/3 of remaining = 0.66
        user3: { type: "divide", value: 1 }, // user3 pays 1/3 of remaining = 0.67
        user4: { type: "divide", value: 1 }, // user4 pays 1/3 of remaining = 0.67
      },
    });

    const result = exportIntoInput(expense);

    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "user1",
        paidFor: {
          user1: 800,
          user2: 66,
          user3: 67,
          user4: 67,
        },
        expense: 1000,
      },
    ];

    expect(result).toStrictEqual(expected);
  });

  test("should distribute rounding errors fairly among divide participants", () => {
    const expense = createExpense({
      paidBy: {
        user1: 1000, // user1 paid 10.00 euros
      },
      shares: {
        user1: { type: "exact", value: 500 }, // user1 pays 500 = 5.00
        user2: { type: "divide", value: 1 }, // user2 pays 1/3 of remaining = 166.67
        user3: { type: "divide", value: 1 }, // user3 pays 1/3 of remaining = 166.67
        user4: { type: "divide", value: 1 }, // user4 pays 1/3 of remaining = 166.67
      },
    });

    const result = exportIntoInput(expense);

    // The remaining 500 cents should be split among 3 people
    // 500 / 3 = 166.67, which rounds to 166, 167, 167
    // Total: 500 + 166 + 167 + 167 = 1000 (exactly)
    const expected: ExpenseInput[] = [
      {
        version: 1,
        paidBy: "user1",
        paidFor: {
          user1: 500,
          user2: 166,
          user3: 167,
          user4: 167,
        },
        expense: 1000,
      },
    ];

    expect(result).toStrictEqual(expected);
  });

  test("preserves main rounding for party balance divide shares", () => {
    const expense = createExpense({
      paidBy: {
        user1: 5,
      },
      shares: {
        user1: { type: "divide", value: 1 },
        user2: { type: "divide", value: 1 },
      },
    });

    expect(exportIntoInput(expense)).toStrictEqual([
      {
        version: 1,
        paidBy: "user1",
        paidFor: {
          user1: 2,
          user2: 3,
        },
        expense: 5,
      },
    ]);
  });

  test("preserves Dinero v1 half-even tie rounding for calculated unit shares", () => {
    const expense = createExpense({
      paidBy: {
        user1: 5,
      },
      shares: {
        user1: { type: "divide", value: 1 },
        user2: { type: "divide", value: 1 },
      },
    });

    expect(getExpenseUnitShares(expense)).toStrictEqual({
      user1: 3,
      user2: 2,
    });
  });
});

describe("findExpenseById", () => {
  function createMockExpense(timestamp?: number) {
    return createExpense(
      {
        paidBy: {
          "1": 50,
        },
        shares: {
          "1": { type: "exact", value: 10 },
          "2": { type: "exact", value: 25 },
          "3": { type: "exact", value: 15 },
        },
      },
      timestamp,
    );
  }

  const expenses = Array.from({ length: 500 }, (_, index) => {
    return createMockExpense(index);
  }).reverse();

  test("finds a random expense at the first half", () => {
    const expense = expenses[100];
    const [result, index] = findExpenseById(expenses, expense.id);

    expect(result).toStrictEqual(expense);
    expect(index).toBe(100);
  });

  test("finds a random expense at the second half", () => {
    const expense = expenses[300];
    const [result, index] = findExpenseById(expenses, expense.id);

    expect(result).toStrictEqual(expense);
    expect(index).toBe(300);
  });

  test("finds first expense", () => {
    const expense = expenses[0];
    const [result, index] = findExpenseById(expenses, expense.id);

    expect(result).toStrictEqual(expense);
    expect(index).toBe(0);
  });

  test("finds last expense", () => {
    const expense = expenses.at(-1)!;
    const [result, index] = findExpenseById(expenses, expense.id);

    expect(result).toStrictEqual(expense);
    expect(index).toBe(499);
  });

  test("finds an expense when concurrent prepends merge out of order", () => {
    const targetExpense = createMockExpense(1);
    const expenses = [targetExpense, createMockExpense(2), createMockExpense(0)];

    const [result, index] = findExpenseById(expenses, targetExpense.id);

    expect(result).toStrictEqual(targetExpense);
    expect(index).toBe(0);
  });
});

describe("getImpactOnBalanceForUser", () => {
  test("should calculate correct impact for reimbursement", () => {
    const expense = createExpense({
      paidBy: {
        user1: 28942, // 289.42 euros in cents
      },
      shares: {
        user2: { type: "exact", value: 28942 },
      },
    });

    const impact = getImpactOnBalanceForUser(expense, "user2");

    // When user1 pays for user2 (reimbursement), user2's balance impact should be negative
    // because someone else paid for them
    expect(impact).toBe(-28942);
  });

  test("should calculate correct impact for expense where user pays", () => {
    const expense = createExpense({
      paidBy: {
        user1: 10000, // 100.00 euros in cents
      },
      shares: {
        user1: { type: "exact", value: 5000 }, // 50.00 euros
        user2: { type: "exact", value: 5000 }, // 50.00 euros
      },
    });

    const impact = getImpactOnBalanceForUser(expense, "user1");

    // user1 pays 100 but only owes 50, so net impact should be +50 (out of pocket)
    expect(impact).toBe(5000);
  });

  test("should calculate correct impact for expense where user receives money", () => {
    const expense = createExpense({
      paidBy: {
        user1: 10000, // 100.00 euros in cents
      },
      shares: {
        user2: { type: "exact", value: 6000 }, // 60.00 euros
        user1: { type: "exact", value: 4000 }, // 40.00 euros
      },
    });

    const impact = getImpactOnBalanceForUser(expense, "user2");

    // user2 receives 60 but owes 0, so net impact should be -60 (receiving money)
    expect(impact).toBe(-6000);
  });

  test("should calculate zero impact when user is not involved", () => {
    const expense = createExpense({
      paidBy: {
        user1: 10000, // 100.00 euros in cents
      },
      shares: {
        user2: { type: "exact", value: 10000 }, // 100.00 euros
      },
    });

    const impact = getImpactOnBalanceForUser(expense, "user3");

    // user3 is not involved in this expense, so impact should be 0
    expect(impact).toBe(0);
  });
});

describe("calculateBalancesByParticipant", () => {
  test("preserves main rounding for party balances", () => {
    const expense = createExpense({
      paidBy: {
        alice: 5,
      },
      shares: {
        alice: { type: "divide", value: 1 },
        bob: { type: "divide", value: 1 },
      },
    });

    const balances = calculateBalancesByParticipant([expense], {
      alice: { id: "alice", name: "Alice" },
      bob: { id: "bob", name: "Bob" },
    });

    expect(balances.alice.stats.balance).toBe(3);
    expect(balances.bob.stats.balance).toBe(-3);
    expect(balances.alice.stats.diffs.bob.diffUnsplitted).toBe(3);
    expect(balances.bob.stats.diffs.alice.diffUnsplitted).toBe(-3);
  });
});

describe("participants with zero shares", () => {
  test.each([
    { name: "missing cents", total: 1000, weights: [1, 1, 1, 0], expected: [334, 333, 333, 0] },
    { name: "extra cents", total: 200, weights: [1, 1, 1, 0], expected: [66, 67, 67, 0] },
    {
      name: "more than one cent",
      total: 500,
      weights: [1, 1, 1, 1, 1, 1, 0],
      expected: [84, 84, 83, 83, 83, 83, 0],
    },
    { name: "zero listed first", total: 1000, weights: [0, 1, 1, 1], expected: [0, 334, 333, 333] },
  ])("never receive leftover cents: $name", ({ total, weights, expected }) => {
    const ids = weights.map((_, index) => `user${index}`);

    const expense = createExpense({
      paidBy: { payer: total },
      shares: Object.fromEntries(
        ids.map((id, index) => [id, { type: "divide", value: weights[index] }]),
      ),
    });

    const expectedShares = Object.fromEntries(ids.map((id, index) => [id, expected[index]]));

    const balances = calculateBalancesByParticipant(
      [expense],
      Object.fromEntries(["payer", ...ids].map((id) => [id, { id, name: id }])),
    );

    expect(getExpenseUnitShares(expense)).toStrictEqual(expectedShares);
    expect(Object.fromEntries(ids.map((id) => [id, balances[id].stats.userOwes]))).toStrictEqual(
      expectedShares,
    );
    expect(balances.payer.stats.owedToUser).toBe(total);
  });
});

describe("saving photo changes to a stored expense", () => {
  test.each([
    ["abc", "a"],
    ["ab", ""],
    ["abcd", "d"],
    ["abc", "c"],
    ["abcd", "ad"],
    ["a", "abc"],
    ["abc", "cba"],
  ])("changes %s to %s in the document and its reopened copy", (before, after) => {
    // SAFETY: These synthetic IDs are only stored and compared, never loaded.
    const photos = (ids: string) => ids.split("") as Expense["photos"];

    const expense = {
      ...createExpense({ paidBy: { alice: 100 }, shares: { alice: { type: "divide", value: 1 } } }),
      photos: photos(before),
    };

    const doc = Automerge.change(Automerge.from({ expense }), (draft) => {
      applyExpenseDiff(draft.expense, { ...expense, photos: photos(after) });
    });

    expect(doc.expense.photos).toEqual(photos(after));
    expect(Automerge.load(Automerge.save(doc))).toEqual(doc);
  });
});

describe("transferKind hashing, diffing, and helpers", () => {
  test("preserves legacy hashes when transferKind is absent and distinguishes each transferKind", () => {
    const base: Expense = {
      id: "01J00000000000000000000000:chunk-fixed",
      name: "Paid debt to Bob",
      paidAt: new Date("2026-01-15T10:30:00.000Z"),
      paidBy: { alice: 2500 },
      shares: { bob: { type: "divide", value: 1 } },
      photos: [],
      __hash: "",
    };

    const legacyTransfer: Expense = {
      ...base,
      isTransfer: true,
    };

    const settlement: Expense = {
      ...legacyTransfer,
      transferKind: "settlement",
    };

    const crossGroupOut: Expense = {
      ...legacyTransfer,
      transferKind: "cross-group-out",
    };

    const crossGroupIn: Expense = {
      ...legacyTransfer,
      transferKind: "cross-group-in",
    };

    // Pinned pre-change MD5 digest for this fixed fixture without transferKind.
    expect(calculateExpenseHash(base)).toBe("76debc4d5b10072d9cfd2b64557e14f6");
    expect(calculateExpenseHash(legacyTransfer)).toBe("76debc4d5b10072d9cfd2b64557e14f6");
    expect(calculateExpenseHash(settlement)).not.toBe(calculateExpenseHash(legacyTransfer));
    expect(calculateExpenseHash(crossGroupOut)).not.toBe(calculateExpenseHash(settlement));
    expect(calculateExpenseHash(crossGroupIn)).not.toBe(calculateExpenseHash(crossGroupOut));
    expect(calculateExpenseHash(crossGroupIn)).not.toBe(calculateExpenseHash(settlement));
  });

  test("applies transferKind additions, updates, preservation, and removals via applyExpenseDiff", () => {
    const base = createExpense({
      paidBy: { alice: 2500 },
      shares: { bob: { type: "divide", value: 1 } },
    });

    const withSettlement: Expense = {
      ...base,
      isTransfer: true,
      transferKind: "settlement",
    };

    applyExpenseDiff(base, withSettlement);
    expect(base.isTransfer).toBe(true);
    expect(base.transferKind).toBe("settlement");

    applyExpenseDiff(base, {
      ...base,
      name: "Renamed settlement",
    });
    expect(base.name).toBe("Renamed settlement");
    expect(base.isTransfer).toBe(true);
    expect(base.transferKind).toBe("settlement");

    applyExpenseDiff(base, {
      ...base,
      transferKind: "cross-group-out",
    });
    expect(base.transferKind).toBe("cross-group-out");

    applyExpenseDiff(base, {
      ...base,
      transferKind: undefined,
    });
    expect(Object.hasOwn(base, "transferKind")).toBe(false);
    expect(base.isTransfer).toBe(true);

    expect(() =>
      applyExpenseDiff(base, {
        ...base,
        isTransfer: false,
        transferKind: "cross-group-out",
      }),
    ).toThrow("transferKind requires isTransfer to be true");
    expect(base.isTransfer).toBe(true);
    expect(Object.hasOwn(base, "transferKind")).toBe(false);
  });

  test("omits unset transfer fields rather than producing undefined keys", () => {
    expect(getExpenseTransferFields({})).toStrictEqual({});
    expect(
      getExpenseTransferFields({ isTransfer: undefined, transferKind: undefined }),
    ).toStrictEqual({});
    expect(getExpenseTransferFields({ isTransfer: false })).toStrictEqual({ isTransfer: false });
    expect(getExpenseTransferFields({ isTransfer: true })).toStrictEqual({ isTransfer: true });
    expect(
      getExpenseTransferFields({ isTransfer: true, transferKind: "cross-group-in" }),
    ).toStrictEqual({
      isTransfer: true,
      transferKind: "cross-group-in",
    });
  });

  test("creates settlement expenses with isTransfer and transferKind settlement", () => {
    const paidAt = new Date("2026-05-01T14:30:00.000Z");

    const settlement = createSettlementExpense({
      name: "Paid debt to Bob",
      paidAt,
      fromId: "alice",
      toId: "bob",
      amount: 3200,
    });

    expect(settlement).toEqual({
      name: "Paid debt to Bob",
      paidAt,
      paidBy: { alice: 3200 },
      shares: { bob: { type: "divide", value: 1 } },
      photos: [],
      isTransfer: true,
      transferKind: "settlement",
    });
    expect(settlement.paidAt).not.toBe(paidAt);
  });
});

function createExpense(
  {
    paidBy,
    shares,
  }: {
    paidBy: Record<ExpenseUser, number>;
    shares: Record<ExpenseUser, ExpenseShare>;
  },
  timestamp?: number,
): Expense {
  return {
    id: createExpenseId("test", timestamp),
    name: "",
    paidAt: new Date(),
    paidBy,
    shares,
    photos: [],
    __hash: "",
  };
}
