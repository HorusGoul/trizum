import { describe, expect, test } from "vite-plus/test";
import {
  calculateBalancesByParticipant,
  calculateExpenseHash,
  createExpenseId,
  type Expense,
  type ExpenseShare,
} from "#src/models/expense.ts";
import type { PartyParticipant } from "#src/models/party.ts";
import {
  calculatePartyWrapped,
  getExpenseBalanceDeltas,
  getExpenseCreatedAtFromId,
  getWrappedCountdownParts,
  getWrappedWeekday,
  pickNotableExpenseNames,
} from "./partyWrapped.ts";

const participants = {
  alice: { id: "alice", name: "Alice" },
  bob: { id: "bob", name: "Bob" },
  carol: { id: "carol", name: "Carol" },
  dave: { id: "dave", name: "Dave" },
} satisfies Record<string, PartyParticipant>;

const now = new Date(2026, 11, 7, 12, 0);

interface ExpenseFixture {
  name: string;
  paidAt: Date;
  paidBy: Record<string, number>;
  shares: Record<string, ExpenseShare>;
  /** When it was logged; defaults to paidAt. */
  loggedAt?: Date;
  isTransfer?: boolean;
  id?: string;
}

function createExpense({ loggedAt, id, ...fixture }: ExpenseFixture): Expense {
  const expense = {
    ...fixture,
    id: id ?? createExpenseId("chunk", (loggedAt ?? fixture.paidAt).getTime()),
    photos: [],
    __hash: "",
  };

  return { ...expense, __hash: calculateExpenseHash(expense) };
}

function split(...ids: string[]): Record<string, ExpenseShare> {
  return Object.fromEntries(ids.map((id) => [id, { type: "divide", value: 1 }]));
}

function transfer(fromId: string, toId: string, amount: number, paidAt: Date): Expense {
  return createExpense({
    name: "Transfer",
    isTransfer: true,
    paidAt,
    paidBy: { [fromId]: amount },
    shares: { [toId]: { type: "exact", value: amount } },
  });
}

function wrapped(expenses: Expense[], currentParticipantId = "alice", at = now) {
  return calculatePartyWrapped({
    expenses,
    participants,
    currentParticipantId,
    year: 2026,
    now: at,
  });
}

describe("getExpenseCreatedAtFromId", () => {
  test("decodes the ULID time that prefixes an expense ID", () => {
    const loggedAt = new Date(2026, 4, 2, 23, 41, 7);

    expect(getExpenseCreatedAtFromId(createExpenseId("chunk", loggedAt.getTime()))).toEqual(
      loggedAt,
    );
  });

  test("returns null for IDs without a valid ULID", () => {
    expect(getExpenseCreatedAtFromId("not-a-ulid:chunk")).toBeNull();
    expect(getExpenseCreatedAtFromId("")).toBeNull();
    expect(getExpenseCreatedAtFromId(":chunk")).toBeNull();
    expect(getExpenseCreatedAtFromId("ZZZZZZZZZZZZZZZZZZZZZZZZZZ:chunk")).toBeNull();
  });
});

test("getWrappedWeekday starts the week on Monday", () => {
  expect(getWrappedWeekday(new Date(2026, 0, 5))).toBe(0);
  expect(getWrappedWeekday(new Date(2026, 0, 11))).toBe(6);
});

describe("calculatePartyWrapped", () => {
  test("only counts expenses paid within the calendar year", () => {
    const result = wrapped([
      createExpense({
        name: "New Year's Eve 2025",
        paidAt: new Date(2025, 11, 31, 23, 59),
        paidBy: { alice: 1000 },
        shares: split("alice", "bob"),
      }),
      createExpense({
        name: "First breakfast",
        paidAt: new Date(2026, 0, 1, 0, 0),
        paidBy: { alice: 2000 },
        shares: split("alice", "bob"),
      }),
      createExpense({
        name: "2027 opener",
        paidAt: new Date(2027, 0, 1, 0, 0),
        paidBy: { alice: 3000 },
        shares: split("alice", "bob"),
      }),
    ]);

    expect(result.summary).toMatchObject({
      totalSpent: 2000,
      expenseCount: 1,
      activeParticipantCount: 2,
      yourExpenseCount: 1,
      yourShareTotal: 1000,
      yourPaidTotal: 2000,
    });
    expect(result.hasActivity).toBe(true);
    expect(result.currentParticipant).toEqual({ participantId: "alice", name: "Alice" });
  });

  test("reports an empty year without throwing", () => {
    const result = wrapped([]);

    expect(result.hasActivity).toBe(false);
    expect(result.amounts).toEqual({
      involvedExpenseCount: 0,
      highestExpense: null,
      lowestExpense: null,
    });
    expect(result.months.months).toHaveLength(12);
    expect(result.months.peakPaidMonth).toBeNull();
    expect(result.months.peakOwedMonth).toBeNull();
    expect(result.partners).toEqual([]);
    expect(result.payers).toEqual([]);
    expect(result.weekdays.peakDay).toBeNull();
    expect(result.chronotype).toMatchObject({
      persona: "balanced",
      source: "none",
      sampleCount: 0,
    });
    expect(result.settlements).toMatchObject({
      count: 0,
      biggestSettlement: null,
      topSettler: null,
    });
    expect(result.balanceTimeline.mostTimePositive).toBeNull();
    expect(result.balanceTimeline.mostTimeNegative).toBeNull();
  });

  describe("highest and lowest amounts", () => {
    test("ranks your expenses by total and reports your share and payment", () => {
      const result = wrapped([
        createExpense({
          name: "Flights",
          paidAt: new Date(2026, 5, 10),
          paidBy: { bob: 90000 },
          shares: split("alice", "bob", "carol"),
        }),
        createExpense({
          name: "Gum",
          paidAt: new Date(2026, 6, 2),
          paidBy: { alice: 150 },
          shares: split("alice", "bob"),
        }),
        createExpense({
          name: "Dinner",
          paidAt: new Date(2026, 6, 3),
          paidBy: { alice: 6000 },
          shares: split("alice", "bob"),
        }),
        createExpense({
          name: "Not yours",
          paidAt: new Date(2026, 6, 4),
          paidBy: { carol: 999999 },
          shares: split("carol", "dave"),
        }),
        createExpense({
          name: "Coffee for Bob",
          paidAt: new Date(2026, 6, 5),
          paidBy: { alice: 100 },
          shares: split("bob"),
          isTransfer: true,
        }),
      ]);

      expect(result.amounts.involvedExpenseCount).toBe(3);
      expect(result.amounts.highestExpense).toMatchObject({
        name: "Flights",
        totalAmount: 90000,
        shareAmount: 30000,
        paidAmount: 0,
        payers: [{ participantId: "bob", name: "Bob", amount: 90000 }],
      });
      expect(result.amounts.lowestExpense).toMatchObject({
        name: "Gum",
        totalAmount: 150,
        shareAmount: 75,
        paidAmount: 150,
      });
    });

    test("does not repeat a single expense as both highest and lowest", () => {
      const result = wrapped([
        createExpense({
          name: "Only one",
          paidAt: new Date(2026, 1, 1),
          paidBy: { alice: 500 },
          shares: split("alice"),
        }),
      ]);

      expect(result.amounts.highestExpense?.name).toBe("Only one");
      expect(result.amounts.lowestExpense).toBeNull();
    });

    test("breaks equal totals by your share, then by date", () => {
      const result = wrapped([
        createExpense({
          name: "Later small share",
          paidAt: new Date(2026, 3, 2),
          paidBy: { bob: 1000 },
          shares: split("alice", "bob", "carol", "dave"),
        }),
        createExpense({
          name: "Big share",
          paidAt: new Date(2026, 3, 3),
          paidBy: { bob: 1000 },
          shares: split("alice", "bob"),
        }),
        createExpense({
          name: "Earlier small share",
          paidAt: new Date(2026, 3, 1),
          paidBy: { bob: 1000 },
          shares: split("alice", "bob", "carol", "dave"),
        }),
      ]);

      expect(result.amounts.highestExpense?.name).toBe("Big share");
      expect(result.amounts.lowestExpense?.name).toBe("Later small share");
    });
  });

  test("finds the months you paid and owed the most", () => {
    const result = wrapped([
      createExpense({
        name: "March rent",
        paidAt: new Date(2026, 2, 1),
        paidBy: { alice: 80000 },
        shares: split("alice", "bob"),
      }),
      createExpense({
        name: "March pizza",
        paidAt: new Date(2026, 2, 20),
        paidBy: { bob: 3000 },
        shares: split("alice", "bob"),
      }),
      createExpense({
        name: "August trip",
        paidAt: new Date(2026, 7, 5),
        paidBy: { bob: 40000 },
        shares: split("alice", "bob"),
      }),
      createExpense({
        name: "Solo gift",
        paidAt: new Date(2026, 10, 5),
        paidBy: { alice: 2000 },
        shares: split("alice"),
      }),
    ]);

    expect(result.months.months[2]).toEqual({
      month: 2,
      paid: 80000,
      owed: 1500,
      share: 41500,
      expenseCount: 2,
    });
    expect(result.months.months[10]).toEqual({
      month: 10,
      paid: 2000,
      owed: 0,
      share: 2000,
      expenseCount: 1,
    });
    expect(result.months.peakPaidMonth?.month).toBe(2);
    expect(result.months.peakOwedMonth?.month).toBe(7);
  });

  test("ranks partners by shared expenses, then shared spend, then name", () => {
    const result = wrapped([
      createExpense({
        name: "A",
        paidAt: new Date(2026, 0, 2),
        paidBy: { alice: 1000 },
        shares: split("alice", "bob", "carol"),
      }),
      createExpense({
        name: "B",
        paidAt: new Date(2026, 0, 3),
        paidBy: { bob: 500 },
        shares: split("alice", "bob"),
      }),
      createExpense({
        name: "C",
        paidAt: new Date(2026, 0, 4),
        paidBy: { carol: 5000 },
        shares: split("alice", "carol", "dave"),
      }),
      createExpense({
        name: "D",
        paidAt: new Date(2026, 0, 5),
        paidBy: { dave: 400 },
        shares: split("alice", "dave"),
      }),
      createExpense({
        name: "Without you",
        paidAt: new Date(2026, 0, 6),
        paidBy: { bob: 99999 },
        shares: split("bob", "dave"),
      }),
    ]);

    expect(
      result.partners.map(({ participantId, sharedExpenseCount, sharedTotalAmount }) => ({
        participantId,
        sharedExpenseCount,
        sharedTotalAmount,
      })),
    ).toEqual([
      { participantId: "carol", sharedExpenseCount: 2, sharedTotalAmount: 6000 },
      { participantId: "dave", sharedExpenseCount: 2, sharedTotalAmount: 5400 },
      { participantId: "bob", sharedExpenseCount: 2, sharedTotalAmount: 1500 },
    ]);
    expect(result.partners[0].percentOfYourExpenses).toBe(50);
  });

  test("ignores participants with a zero share when finding partners", () => {
    const result = wrapped([
      createExpense({
        name: "Exact split",
        paidAt: new Date(2026, 0, 2),
        paidBy: { alice: 1000 },
        shares: {
          alice: { type: "exact", value: 1000 },
          bob: { type: "exact", value: 0 },
        },
      }),
    ]);

    expect(result.partners).toEqual([]);
  });

  test("ranks who paid the most times across the whole group", () => {
    const result = wrapped([
      createExpense({
        name: "1",
        paidAt: new Date(2026, 1, 1),
        paidBy: { bob: 100 },
        shares: split("bob", "carol"),
      }),
      createExpense({
        name: "2",
        paidAt: new Date(2026, 1, 2),
        paidBy: { bob: 100, carol: 200 },
        shares: split("bob", "carol"),
      }),
      createExpense({
        name: "3",
        paidAt: new Date(2026, 1, 3),
        paidBy: { carol: 50 },
        shares: split("carol", "dave"),
      }),
      createExpense({
        name: "4",
        paidAt: new Date(2026, 1, 4),
        paidBy: { alice: 250 },
        shares: split("alice", "dave"),
      }),
      createExpense({
        name: "5",
        paidAt: new Date(2026, 1, 5),
        paidBy: { dave: 250 },
        shares: split("alice", "dave"),
      }),
      transfer("alice", "bob", 9999, new Date(2026, 1, 6)),
    ]);

    expect(
      result.payers.map(({ participantId, timesPaid, totalPaid }) => [
        participantId,
        timesPaid,
        totalPaid,
      ]),
    ).toEqual([
      ["carol", 2, 250],
      ["bob", 2, 200],
      ["alice", 1, 250],
      ["dave", 1, 250],
    ]);
  });

  test("buckets group activity by weekday, Monday first", () => {
    const monday = new Date(2026, 0, 5, 10);
    const friday = new Date(2026, 0, 9, 21);

    const result = wrapped([
      createExpense({ name: "M", paidAt: monday, paidBy: { bob: 100 }, shares: split("bob") }),
      createExpense({ name: "F1", paidAt: friday, paidBy: { bob: 300 }, shares: split("bob") }),
      createExpense({
        name: "F2",
        paidAt: new Date(2026, 0, 16, 9),
        paidBy: { carol: 200 },
        shares: split("carol"),
      }),
      transfer("bob", "carol", 100, monday),
    ]);

    expect(result.weekdays.days.map((day) => day.count)).toEqual([1, 0, 0, 0, 2, 0, 0]);
    expect(result.weekdays.days[4]).toEqual({ weekday: 4, count: 2, totalAmount: 500 });
    expect(result.weekdays.peakDay?.weekday).toBe(4);
    expect(result.weekdays.maxCount).toBe(2);
  });

  test("breaks weekday count ties by amount", () => {
    const result = wrapped([
      createExpense({
        name: "Tue",
        paidAt: new Date(2026, 0, 6),
        paidBy: { bob: 100 },
        shares: split("bob"),
      }),
      createExpense({
        name: "Sun",
        paidAt: new Date(2026, 0, 11),
        paidBy: { bob: 900 },
        shares: split("bob"),
      }),
    ]);

    expect(result.weekdays.peakDay?.weekday).toBe(6);
  });

  describe("chronotype", () => {
    function loggedAt(hour: number, minute = 0) {
      return createExpense({
        name: `Logged ${hour}:${minute}`,
        paidAt: new Date(2026, 3, 1),
        loggedAt: new Date(2026, 3, 1, hour, minute),
        paidBy: { alice: 100 },
        shares: split("alice", "bob"),
      });
    }

    test("classifies a night owl from the ULID logging time", () => {
      const result = wrapped([loggedAt(23, 15), loggedAt(1, 30), loggedAt(19), loggedAt(9)]);

      expect(result.chronotype.persona).toBe("night-owl");
      expect(result.chronotype.source).toBe("you");
      expect(result.chronotype.sampleCount).toBe(4);
      expect(result.chronotype.buckets).toEqual({
        earlyBird: 1,
        afternoon: 0,
        evening: 1,
        nightOwl: 2,
      });
      expect(result.chronotype.nightOwlPercent).toBe(75);
      expect(result.chronotype.earlyBirdPercent).toBe(25);
      expect(result.chronotype.hourCounts[23]).toBe(1);
      expect(result.chronotype.hourCounts[1]).toBe(1);
      expect(result.chronotype.latestExpense?.name).toBe("Logged 1:30");
      expect(result.chronotype.earliestExpense?.name).toBe("Logged 9:0");
    });

    test("classifies an early bird", () => {
      const result = wrapped([loggedAt(6), loggedAt(7, 45), loggedAt(7, 50), loggedAt(14)]);

      expect(result.chronotype.persona).toBe("early-bird");
      expect(result.chronotype.peakHour).toBe(7);
      expect(result.chronotype.earliestExpense?.name).toBe("Logged 6:0");
      expect(result.chronotype.latestExpense?.name).toBe("Logged 14:0");
    });

    test("stays balanced when the afternoon dominates", () => {
      const result = wrapped([
        loggedAt(13),
        loggedAt(14),
        loggedAt(15),
        loggedAt(16),
        loggedAt(20),
      ]);

      expect(result.chronotype.persona).toBe("balanced");
    });

    test("falls back to group expenses and skips IDs without a ULID", () => {
      const result = wrapped([
        createExpense({
          name: "Group late",
          paidAt: new Date(2026, 3, 1),
          loggedAt: new Date(2026, 3, 1, 2),
          paidBy: { bob: 100 },
          shares: split("bob", "carol"),
        }),
        createExpense({
          id: "legacy-id:chunk",
          name: "Legacy",
          paidAt: new Date(2026, 3, 1),
          paidBy: { bob: 100 },
          shares: split("bob", "carol"),
        }),
      ]);

      expect(result.chronotype.source).toBe("group");
      expect(result.chronotype.sampleCount).toBe(1);
      expect(result.chronotype.persona).toBe("night-owl");
    });
  });

  describe("balance timeline", () => {
    test("matches calculateBalancesByParticipant, including uneven multi-payer splits", () => {
      const expenses = [
        createExpense({
          name: "Uneven",
          paidAt: new Date(2026, 0, 3),
          paidBy: { alice: 1001, bob: 502 },
          shares: {
            alice: { type: "divide", value: 1 },
            bob: { type: "divide", value: 2 },
            carol: { type: "exact", value: 333 },
          },
        }),
        createExpense({
          name: "Thirds",
          paidAt: new Date(2026, 0, 4),
          paidBy: { carol: 1000 },
          shares: split("alice", "bob", "carol"),
        }),
        transfer("bob", "carol", 250, new Date(2026, 0, 5)),
      ];

      const participantIds = new Set(Object.keys(participants));
      const totals = new Map<string, number>();

      for (const expense of expenses) {
        for (const [participantId, delta] of getExpenseBalanceDeltas(expense, participantIds)) {
          totals.set(participantId, (totals.get(participantId) ?? 0) + delta);
        }
      }

      const balances = calculateBalancesByParticipant(expenses, participants);

      for (const participantId of participantIds) {
        expect(totals.get(participantId) ?? 0).toBe(balances[participantId].stats.balance);
      }

      const result = wrapped(expenses);

      for (const entry of result.balanceTimeline.participants) {
        expect(entry.endingBalance).toBe(balances[entry.participantId].stats.balance);
      }
    });

    test("starts from pre-year balances and settles with transfers", () => {
      const yearStart = new Date(2026, 0, 1);
      const settledAt = new Date(2026, 2, 1);
      const at = new Date(2026, 5, 1);

      const result = wrapped(
        [
          createExpense({
            name: "Old debt",
            paidAt: new Date(2025, 6, 1),
            paidBy: { alice: 2000 },
            shares: split("alice", "bob"),
          }),
          transfer("bob", "alice", 1000, settledAt),
        ],
        "alice",
        at,
      );

      const timeline = result.balanceTimeline;
      const alice = timeline.participants.find((entry) => entry.participantId === "alice");
      const bob = timeline.participants.find((entry) => entry.participantId === "bob");
      const carol = timeline.participants.find((entry) => entry.participantId === "carol");

      expect(timeline.windowStart).toEqual(yearStart);
      expect(timeline.windowEnd).toEqual(at);
      expect(timeline.windowMs).toBe(at.getTime() - yearStart.getTime());
      expect(alice).toMatchObject({
        startingBalance: 1000,
        endingBalance: 0,
        positiveMs: settledAt.getTime() - yearStart.getTime(),
        negativeMs: 0,
        evenMs: at.getTime() - settledAt.getTime(),
        peakPositiveBalance: 1000,
      });
      expect(bob).toMatchObject({
        startingBalance: -1000,
        endingBalance: 0,
        negativeMs: settledAt.getTime() - yearStart.getTime(),
        deepestNegativeBalance: -1000,
      });
      expect(carol?.evenMs).toBe(timeline.windowMs);
      expect(timeline.mostTimePositive?.participantId).toBe("alice");
      expect(timeline.mostTimeNegative?.participantId).toBe("bob");
      expect(alice?.positivePercent).toBeCloseTo(
        ((settledAt.getTime() - yearStart.getTime()) / timeline.windowMs) * 100,
      );
      expect(alice?.positiveDays).toBeCloseTo(
        (settledAt.getTime() - yearStart.getTime()) / 86_400_000,
      );
    });

    test("orders same-day expenses by their logging time", () => {
      const day = new Date(2026, 1, 1);

      const result = wrapped(
        [
          // Logged second: Bob pays back right after Alice fronted lunch.
          createExpense({
            name: "Payback",
            isTransfer: true,
            paidAt: day,
            loggedAt: new Date(2026, 1, 1, 15),
            paidBy: { bob: 500 },
            shares: { alice: { type: "exact", value: 500 } },
          }),
          createExpense({
            name: "Lunch",
            paidAt: day,
            loggedAt: new Date(2026, 1, 1, 13),
            paidBy: { alice: 1000 },
            shares: split("alice", "bob"),
          }),
        ],
        "alice",
        new Date(2026, 2, 1),
      );

      const bob = result.balanceTimeline.participants.find(
        (entry) => entry.participantId === "bob",
      );

      // Lunch first, then the payback: Bob dips to -500 before returning to zero.
      expect(bob?.deepestNegativeBalance).toBe(-500);
      expect(bob?.endingBalance).toBe(0);
    });

    test("ignores expenses dated after now and handles a clock before the year", () => {
      const future = createExpense({
        name: "Future",
        paidAt: new Date(2026, 10, 1),
        paidBy: { alice: 1000 },
        shares: split("alice", "bob"),
      });

      const midYear = wrapped([future], "alice", new Date(2026, 5, 1));

      expect(midYear.balanceTimeline.mostTimePositive).toBeNull();
      expect(midYear.balanceTimeline.participants.every((entry) => entry.endingBalance === 0)).toBe(
        true,
      );

      const beforeYear = wrapped([future], "alice", new Date(2025, 5, 1));

      expect(beforeYear.balanceTimeline.windowMs).toBe(0);
      expect(beforeYear.balanceTimeline.windowDays).toBe(0);
      expect(beforeYear.balanceTimeline.participants[0].positivePercent).toBe(0);
    });
  });

  test("summarizes settled debts", () => {
    const result = wrapped([
      transfer("bob", "alice", 3000, new Date(2026, 3, 1)),
      transfer("bob", "carol", 500, new Date(2026, 4, 1)),
      transfer("alice", "dave", 7000, new Date(2026, 5, 1)),
      transfer("carol", "dave", 7000, new Date(2026, 6, 1)),
      transfer("carol", "dave", 7000, new Date(2025, 6, 1)),
      createExpense({
        name: "Not a transfer",
        paidAt: new Date(2026, 6, 1),
        paidBy: { bob: 99999 },
        shares: split("bob", "alice"),
      }),
    ]);

    expect(result.settlements).toMatchObject({
      count: 4,
      totalAmount: 17500,
      userSettledCount: 2,
      userSettledAmount: 10000,
      userPaidCount: 1,
      userReceivedCount: 1,
    });
    expect(result.settlements.biggestSettlement).toEqual({
      expenseId: expect.any(String),
      fromId: "alice",
      fromName: "Alice",
      toId: "dave",
      toName: "Dave",
      amount: 7000,
      paidAt: new Date(2026, 5, 1),
    });
    expect(result.settlements.topSettler).toEqual({
      participantId: "bob",
      name: "Bob",
      count: 2,
      totalAmount: 3500,
    });
    expect(result.summary.transferCount).toBe(4);
  });
});

function bill(
  name: string,
  amount: number,
  paidAt = new Date(2026, 2, 3, 12),
  payerId = "bob",
  shares: Record<string, ExpenseShare> = split("alice", "bob"),
): Expense {
  return createExpense({ name, paidAt, paidBy: { [payerId]: amount }, shares });
}

describe("pickNotableExpenseNames", () => {
  test("ranks recurring names first, then the biggest single bills", () => {
    const names = pickNotableExpenseNames([
      bill("Villa", 90000),
      bill("Tapas night", 4000),
      bill("Coffee", 300),
      bill("Tapas night", 3500),
      bill("Coffee", 250),
      bill("Coffee", 400),
      bill("Concert tickets", 12000),
      bill("Gum", 100),
    ]);

    expect(names).toEqual(["Coffee", "Tapas night", "Villa", "Concert tickets", "Gum"]);
  });

  test("breaks recurrence ties by total spend and single-bill ties by name", () => {
    const names = pickNotableExpenseNames([
      bill("Taxi", 1000),
      bill("Taxi", 1000),
      bill("Dinner", 3000),
      bill("Dinner", 3000),
      bill("Zoo", 500),
      bill("Aquarium", 500),
    ]);

    expect(names).toEqual(["Dinner", "Taxi", "Aquarium", "Zoo"]);
  });

  test("merges names case-insensitively and keeps the most used spelling", () => {
    const names = pickNotableExpenseNames([
      bill("tapas  night", 1000),
      bill("Tapas Night", 1000),
      bill("  Tapas Night ", 1000),
      bill("   ", 99999),
    ]);

    expect(names).toEqual(["Tapas Night"]);
  });

  test("skips transfers, respects the limit, and trims long names", () => {
    const longName = "An extremely long expense name that never ends";

    const names = pickNotableExpenseNames(
      [
        transfer("bob", "alice", 999999, new Date(2026, 1, 1)),
        bill(longName, 5000),
        bill("Second", 4000),
        bill("Third", 3000),
      ],
      2,
    );

    expect(names).toEqual(["An extremely long expense…", "Second"]);
  });
});

describe("ticker expenses", () => {
  test("collects group-wide names from the year's non-transfer expenses", () => {
    const result = wrapped([
      bill("Groceries", 2000),
      bill("Groceries", 2500),
      bill("Hotel", 50000),
      bill("Old trip", 99999, new Date(2025, 5, 1)),
      transfer("bob", "alice", 80000, new Date(2026, 3, 1)),
    ]);

    expect(result.tickerExpenses.notable).toEqual(["Groceries", "Hotel"]);
  });

  test("avoids repeating decorative expense titles across slides when the party has enough bills", () => {
    const bills = [
      // Peak paid month for Alice: Jan (4 unique paid bills)
      bill("Ski passes", 32000, new Date(2026, 0, 10), "alice", split("alice", "bob")),
      bill("Chalet deposit", 48000, new Date(2026, 0, 11), "alice", split("alice", "bob")),
      bill("Fondue night", 9500, new Date(2026, 0, 12), "alice", split("alice", "bob")),
      bill("Cable car", 7000, new Date(2026, 0, 13), "alice", split("alice", "bob")),
      // Peak owed month for Alice: Mar (4 unique bills paid by Bob)
      bill("Flight tickets", 52000, new Date(2026, 2, 7), "bob", split("alice", "bob")),
      bill("Boutique hotel", 41000, new Date(2026, 2, 8), "bob", split("alice", "bob")),
      bill("Airport shuttle", 5400, new Date(2026, 2, 9), "bob", split("alice", "bob")),
      bill("City museum", 4200, new Date(2026, 2, 10), "bob", split("alice", "bob")),
      // Peak group month: Jul (5 unique group bills on mixed days)
      bill("Boat charter", 60000, new Date(2026, 6, 4), "carol", split("alice", "bob", "carol")),
      bill("Beach club", 18000, new Date(2026, 6, 5), "carol", split("alice", "bob", "carol")),
      bill("Seafood lunch", 14000, new Date(2026, 6, 6), "dave", split("bob", "carol", "dave")),
      bill("Sunset drinks", 8500, new Date(2026, 6, 7), "dave", split("bob", "carol", "dave")),
      bill("Gelato stop", 2100, new Date(2026, 6, 8), "carol", split("alice", "carol")),
      // Peak weekday: Saturdays (2026-09-05, 09-12, 09-19, 09-26 are Saturdays)
      bill("Tapas crawl", 7600, new Date(2026, 8, 5), "bob", split("alice", "bob")),
      bill("Vinyl bar", 4800, new Date(2026, 8, 12), "carol", split("bob", "carol")),
      bill("Late churros", 1900, new Date(2026, 8, 19), "dave", split("carol", "dave")),
      bill("Night taxi", 3100, new Date(2026, 8, 26), "alice", split("alice", "bob")),
    ];

    const { tickerExpenses } = wrapped(bills);

    const decorativeLists = [
      tickerExpenses.months,
      tickerExpenses.monthsOwed,
      tickerExpenses.groupMonths,
      tickerExpenses.weekdays,
    ];

    for (const list of decorativeLists) {
      expect(list.length).toBeGreaterThanOrEqual(4);
    }

    const flattened = decorativeLists.flat().map((name) => name.toLocaleLowerCase());

    expect(new Set(flattened).size).toBe(flattened.length);
    expect(tickerExpenses.months).toContain("Chalet deposit");
    expect(tickerExpenses.monthsOwed).toContain("Flight tickets");
    expect(tickerExpenses.groupMonths).toContain("Boat charter");
  });

  test("reuses group-wide names only when a party has very few distinct bills", () => {
    const result = wrapped([
      bill("Rent", 100000, new Date(2026, 0, 5), "alice"),
      bill("Rent", 100000, new Date(2026, 1, 2), "alice"),
      bill("Snacks", 500, new Date(2026, 1, 3), "bob"),
      bill("Museum", 2500, new Date(2026, 1, 4), "bob"),
    ]);

    expect(result.tickerExpenses.notable).toEqual(["Rent", "Museum", "Snacks"]);
    expect(result.tickerExpenses.banker).toEqual(result.tickerExpenses.notable);
    expect(result.tickerExpenses.weekdays).toHaveLength(3);
    expect(new Set(result.tickerExpenses.weekdays)).toEqual(new Set(["Rent", "Museum", "Snacks"]));
  });

  test("is empty when the year has no expenses", () => {
    const { tickerExpenses } = wrapped([transfer("bob", "alice", 100, new Date(2026, 1, 1))]);

    expect(tickerExpenses).toEqual({
      notable: [],
      weekdays: [],
      months: [],
      monthsOwed: [],
      groupMonths: [],
      partners: [],
      banker: [],
    });
  });
});

describe("running tab and balance flips", () => {
  test("counts balance flips across zero from non-transfer bills and tracks open tab leaders", () => {
    const aliceBob = split("alice", "bob");

    const result = wrapped([
      // Alice +20, Bob -20 (initial move from 0 does not count as a flip)
      bill("Dinner 1", 4000, new Date(2026, 0, 10), "alice", aliceBob),
      // Bob pays 60 -> Alice -10, Bob +10 (flip #1)
      bill("Dinner 2", 6000, new Date(2026, 1, 10), "bob", aliceBob),
      // Alice pays 50 -> Alice +15, Bob -15 (flip #2)
      bill("Dinner 3", 5000, new Date(2026, 2, 10), "alice", aliceBob),
      // Bob pays 10 -> Alice +10, Bob -10 (same signs, still 2 flips)
      bill("Coffee", 1000, new Date(2026, 3, 10), "bob", aliceBob),
    ]);

    expect(result.settlements.count).toBe(0);
    expect(result.balanceTimeline.balanceFlipCount).toBe(2);
    expect(result.balanceTimeline.openTabAmount).toBe(1000);
    expect(result.balanceTimeline.nextPayer?.participantId).toBe("bob");
    expect(result.balanceTimeline.nextPayer?.endingBalance).toBe(-1000);
    expect(result.balanceTimeline.topCreditor?.participantId).toBe("alice");
    expect(result.balanceTimeline.topCreditor?.endingBalance).toBe(1000);
    expect(result.balanceTimeline.currentParticipant?.participantId).toBe("alice");
    expect(result.balanceTimeline.currentParticipant?.flipCount).toBe(2);
    expect(
      result.balanceTimeline.flipRanking.map((entry) => [entry.participantId, entry.flipCount]),
    ).toEqual([
      ["alice", 2],
      ["bob", 2],
    ]);
  });

  test("ranks participants by individual balance flip counts and computes personal peak weekday", () => {
    // 2026-01-09 and 2026-01-30 are Fridays (4); 2026-01-10, 17, 24 are Saturdays (5).
    const aliceBob = split("alice", "bob");
    const bobCarol = split("bob", "carol");

    const result = wrapped([
      // Jan 9 (Fri): Alice +30, Bob -30
      bill("Fri 1", 6000, new Date(2026, 0, 9), "alice", aliceBob),
      // Jan 10 (Sat): Bob pays 20 with Carol -> Bob -20, Carol -10
      bill("Sat 1", 2000, new Date(2026, 0, 10), "bob", bobCarol),
      // Jan 17 (Sat): Carol pays 40 with Bob -> Bob -40, Carol +10 (Carol flip #1)
      bill("Sat 2", 4000, new Date(2026, 0, 17), "carol", bobCarol),
      // Jan 24 (Sat): Bob pays 40 with Carol -> Bob -20, Carol -10 (Carol flip #2)
      bill("Sat 3", 4000, new Date(2026, 0, 24), "bob", bobCarol),
      // Jan 30 (Fri): Bob pays 80 with Alice -> Alice -10 (Alice flip #1), Bob +20 (Bob flip #1)
      bill("Fri 2", 8000, new Date(2026, 0, 30), "bob", aliceBob),
    ]);

    expect(result.weekdays.peakDay?.weekday).toBe(5); // Group peaked Saturday (3)
    expect(result.weekdays.yourPeakDay?.weekday).toBe(4); // Alice peaked Friday (2)
    expect(result.weekdays.yourPeakDay?.count).toBe(2);
    expect(
      result.balanceTimeline.flipRanking.map((entry) => [entry.participantId, entry.flipCount]),
    ).toEqual([
      ["carol", 2],
      ["alice", 1],
      ["bob", 1],
    ]);
    expect(result.balanceTimeline.currentParticipant?.flipCount).toBe(1);
  });

  test("ignores transfer settlements when counting balance flips and detects naturally even tabs", () => {
    const aliceBob = split("alice", "bob");

    const result = wrapped([
      // Alice +20, Bob -20
      bill("Dinner", 4000, new Date(2026, 0, 10), "alice", aliceBob),
      // Bob pays 40 -> both land exactly at 0 without a transfer
      bill("Lunch", 4000, new Date(2026, 1, 10), "bob", aliceBob),
    ]);

    expect(result.settlements.count).toBe(0);
    expect(result.balanceTimeline.balanceFlipCount).toBe(0);
    expect(result.balanceTimeline.openTabAmount).toBe(0);
    expect(result.balanceTimeline.nextPayer).toBeNull();
    expect(result.balanceTimeline.topCreditor).toBeNull();
  });

  test("does not count a transfer overshoot as a balance flip", () => {
    const aliceBob = split("alice", "bob");

    const result = wrapped([
      // Alice +20, Bob -20
      bill("Dinner", 4000, new Date(2026, 0, 10), "alice", aliceBob),
      // Bob overpays transfer by 10 -> Alice -10, Bob +10 (transfer, not a debt-game bill flip)
      transfer("bob", "alice", 3000, new Date(2026, 1, 10)),
    ]);

    expect(result.settlements.count).toBe(1);
    expect(result.balanceTimeline.balanceFlipCount).toBe(0);
    expect(result.balanceTimeline.openTabAmount).toBe(1000);
    expect(result.balanceTimeline.nextPayer?.participantId).toBe("alice");
    expect(result.balanceTimeline.topCreditor?.participantId).toBe("bob");
  });
});

describe("group monthly activity and podium", () => {
  test("finds the busiest month across the whole group and ranks who was most active during it", () => {
    const result = wrapped([
      bill("Jan rent", 100000, new Date(2026, 0, 5), "alice", split("alice", "bob")),
      bill("Aug hotel", 50000, new Date(2026, 7, 2), "bob", split("alice", "bob", "carol")),
      bill("Aug boat", 30000, new Date(2026, 7, 9), "carol", split("bob", "carol")),
      bill("Aug dinner", 12000, new Date(2026, 7, 16), "bob", split("bob", "carol", "dave")),
    ]);

    expect(result.groupMonths.peakActivityMonth?.month).toBe(7); // August
    expect(result.groupMonths.peakActivityMonth?.expenseCount).toBe(3);
    expect(result.groupMonths.peakActivityMonth?.totalAmount).toBe(92000);
    expect(
      result.groupMonths.peakActivityMonth?.topParticipants.map((p) => [
        p.participantId,
        p.expenseCount,
        p.totalShare,
        p.totalPaid,
      ]),
    ).toEqual([
      ["bob", 3, 35667, 62000],
      ["carol", 3, 35667, 30000],
      ["alice", 1, 16666, 0],
      ["dave", 1, 4000, 0],
    ]);
  });

  test("ranks every active participant on the year-end podium by amount paid and tracks the viewer's rank", () => {
    const result = wrapped([
      bill("B1", 1000, new Date(2026, 0, 10), "bob", split("bob", "carol")),
      bill("B2", 2000, new Date(2026, 1, 10), "bob", split("bob", "carol", "dave")),
      bill("B3", 3000, new Date(2026, 2, 10), "carol", split("bob", "carol", "dave")),
      bill("B4", 4000, new Date(2026, 3, 10), "dave", split("alice", "bob", "dave")),
    ]);

    expect(result.podium.totalParticipants).toBe(4);
    expect(
      result.podium.entries.map((entry) => [entry.rank, entry.participantId, entry.totalPaid]),
    ).toEqual([
      [1, "dave", 4000],
      [2, "bob", 3000],
      [3, "carol", 3000],
      [4, "alice", 0],
    ]);
    expect(result.podium.currentParticipant?.rank).toBe(4);
    expect(result.podium.currentParticipant?.participantId).toBe("alice");
  });

  test("builds the 12-month group activity calendar with per-day counts and totals", () => {
    const result = wrapped([
      bill("Jan coffee", 500, new Date(2026, 0, 1), "alice", split("alice", "bob")),
      bill("Jan lunch", 2500, new Date(2026, 0, 1), "bob", split("alice", "bob")),
      bill("Aug boat", 50000, new Date(2026, 7, 15), "carol", split("bob", "carol")),
      transfer("bob", "alice", 1000, new Date(2026, 7, 20)),
    ]);

    expect(result.calendar.months).toHaveLength(12);
    expect(result.calendar.totalExpenseCount).toBe(3);
    expect(result.calendar.activeDayCount).toBe(2);
    expect(result.calendar.activeMonthCount).toBe(2);
    expect(result.calendar.maxDayExpenseCount).toBe(2);
    // 2026-01-01 is a Thursday -> Monday-first index 3, January has 31 days.
    expect(result.calendar.months[0]).toEqual({
      month: 0,
      daysInMonth: 31,
      firstWeekday: 3,
      activeDays: { 1: 2 },
      expenseCount: 2,
    });
    // 2026-02 has 28 days and no expenses.
    expect(result.calendar.months[1].daysInMonth).toBe(28);
    expect(result.calendar.months[1].activeDays).toEqual({});
    // Transfers are excluded from the expense calendar.
    expect(result.calendar.months[7].activeDays).toEqual({ 15: 1 });
  });

  test("separates localized cross-group debt transfers from direct settlements and normalizes incoming direction", () => {
    const result = wrapped([
      bill("Dinner", 10000, new Date(2026, 2, 1), "alice", split("alice", "bob")),
      transfer("bob", "alice", 2500, new Date(2026, 2, 5)),
      {
        ...transfer("bob", "alice", 4000, new Date(2026, 3, 1)),
        name: "Debt transfer to another party",
      },
      {
        // Destination cross-group transfer stores creditor in paidBy and debtor in shares.
        ...transfer("alice", "carol", 6000, new Date(2026, 4, 1)),
        name: "Transferencia de deuda desde otro grupo",
      },
    ]);

    expect(result.settlements.count).toBe(1);
    expect(result.settlements.totalAmount).toBe(2500);
    expect(result.settlements.biggestSettlement?.fromId).toBe("bob");
    expect(result.settlements.biggestSettlement?.toId).toBe("alice");

    expect(result.settlements.crossGroupCount).toBe(2);
    expect(result.settlements.crossGroupOutCount).toBe(1);
    expect(result.settlements.crossGroupOutAmount).toBe(4000);
    expect(result.settlements.crossGroupInCount).toBe(1);
    expect(result.settlements.crossGroupInAmount).toBe(6000);
    expect(result.settlements.crossGroupTotalAmount).toBe(10000);
    // Biggest cross-group transfer is the 6000 incoming one: normalized to debtor (carol) -> creditor (alice).
    expect(result.settlements.biggestCrossGroup?.fromId).toBe("carol");
    expect(result.settlements.biggestCrossGroup?.toId).toBe("alice");
    expect(result.settlements.biggestCrossGroup?.amount).toBe(6000);
  });

  test("classifies renamed debt transfers by explicit transferKind ahead of legacy names", () => {
    const result = wrapped([
      bill("Dinner", 10000, new Date(2026, 2, 1), "alice", split("alice", "bob")),
      {
        ...transfer("bob", "alice", 3000, new Date(2026, 3, 1)),
        name: "Move to vacation",
        transferKind: "cross-group-out",
      },
      {
        ...transfer("alice", "carol", 4500, new Date(2026, 4, 1)),
        name: "Brought from ski trip",
        transferKind: "cross-group-in",
      },
      {
        ...transfer("bob", "alice", 2000, new Date(2026, 5, 1)),
        name: "Debt transfer to another party",
        transferKind: "settlement",
      },
    ]);

    expect(result.settlements.count).toBe(1);
    expect(result.settlements.totalAmount).toBe(2000);
    expect(result.settlements.crossGroupCount).toBe(2);
    expect(result.settlements.crossGroupOutCount).toBe(1);
    expect(result.settlements.crossGroupOutAmount).toBe(3000);
    expect(result.settlements.crossGroupInCount).toBe(1);
    expect(result.settlements.crossGroupInAmount).toBe(4500);
    expect(result.settlements.biggestCrossGroup?.fromId).toBe("carol");
    expect(result.settlements.biggestCrossGroup?.toId).toBe("alice");
  });
});

describe("year-end countdown metadata", () => {
  test("marks the year in progress before Jan 1 and computes DST-safe day-of-year and parts", () => {
    const dec20 = new Date(2026, 11, 20, 17, 17, 41);

    const result = calculatePartyWrapped({
      expenses: [bill("Dinner", 4000, new Date(2026, 5, 10), "alice", split("alice", "bob"))],
      participants,
      currentParticipantId: "alice",
      year: 2026,
      now: dec20,
    });

    expect(result.countdown.isYearInProgress).toBe(true);
    expect(result.countdown.dayOfYear).toBe(354);
    expect(result.countdown.totalDaysInYear).toBe(365);
    expect(result.countdown.yearElapsedPercent).toBe(97);

    const parts = getWrappedCountdownParts(
      result.countdown.yearEndsAtMs,
      result.countdown.capturedAtMs,
    );

    expect(parts).toEqual({
      remainingMs: new Date(2027, 0, 1).getTime() - dec20.getTime(),
      days: 11,
      hours: 6,
      minutes: 42,
      seconds: 19,
      isComplete: false,
    });
  });

  test("marks the year closed at midnight on Jan 1 of the next year and clamps countdown parts to zero", () => {
    const jan1 = new Date(2027, 0, 1, 0, 0, 0);

    const result = calculatePartyWrapped({
      expenses: [bill("Dinner", 4000, new Date(2026, 5, 10), "alice", split("alice", "bob"))],
      participants,
      currentParticipantId: "alice",
      year: 2026,
      now: jan1,
    });

    expect(result.countdown.isYearInProgress).toBe(false);
    expect(result.countdown.dayOfYear).toBe(365);
    expect(result.countdown.yearElapsedPercent).toBe(100);

    expect(getWrappedCountdownParts(result.countdown.yearEndsAtMs, jan1.getTime() + 5000)).toEqual({
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      isComplete: true,
    });
  });

  test("accounts for leap years in totalDaysInYear", () => {
    const result = calculatePartyWrapped({
      expenses: [],
      participants,
      currentParticipantId: "alice",
      year: 2024,
      now: new Date(2024, 11, 20, 12, 0, 0),
    });

    expect(result.countdown.isYearInProgress).toBe(true);
    expect(result.countdown.totalDaysInYear).toBe(366);
    expect(result.countdown.dayOfYear).toBe(355);
  });
});
