import { i18n } from "@lingui/core";
import { describe, expect, it } from "vite-plus/test";
import { calculatePartyWrapped } from "#src/lib/partyWrapped.ts";
import type { Expense } from "#src/models/expense.ts";
import type { PartyParticipant } from "#src/models/party.ts";
import {
  buildWrappedShareCards,
  createWrappedFormatters,
  refreshWrappedCountdownCard,
} from "./wrappedContent.ts";

i18n.load("en", {});

i18n.activate("en");

const PARTICIPANTS = {
  alice: { id: "alice", name: "Alice" },
  bob: { id: "bob", name: "Bob" },
} satisfies Record<string, PartyParticipant>;

function makeBill(id: string, name: string, amount: number, paidAt: Date): Expense {
  return {
    id,
    name,
    paidAt,
    paidBy: { alice: amount },
    shares: {
      alice: { type: "divide", value: 1 },
      bob: { type: "divide", value: 1 },
    },
    photos: [],
    __hash: id,
  };
}

function makeTransfer(id: string, name: string, amount: number, paidAt: Date): Expense {
  return {
    id,
    name,
    paidAt,
    paidBy: { bob: amount },
    shares: { alice: { type: "exact", value: amount } },
    photos: [],
    isTransfer: true,
    __hash: id,
  };
}

describe("createWrappedFormatters", () => {
  it.each([
    ["en", "€90.75", "€91"],
    ["es", "90,75\u00A0€", "91\u00A0€"],
  ])("formats exact and rounded amounts in %s", (locale, amount, rounded) => {
    const format = createWrappedFormatters(locale, "EUR");

    expect(format.money(9075)).toBe(amount);
    expect(format.moneyRounded(9075)).toBe(rounded);
  });

  it("keeps 12-hour day periods for 12-hour locales", () => {
    const format = createWrappedFormatters("en-US", "EUR");

    expect(format.hour(23)).toMatch(/11\s*PM/i);
    expect(format.hour(7)).toMatch(/7\s*AM/i);
  });

  it("includes minutes for 24-hour locales so peak hours read as a time of day", () => {
    for (const locale of ["es", "es-ES", "de-DE", "fr-FR"]) {
      const format = createWrappedFormatters(locale, "EUR");

      expect(format.hour(23)).toContain(":00");
      expect(format.hour(23)).toContain("23");
    }
  });
});

describe("buildWrappedShareCards settled vs debtTransfers slides", () => {
  const party = { name: "Tokyo Trip", symbol: "🗼" };
  const format = createWrappedFormatters("en-US", "EUR");
  const now = new Date(2026, 11, 31);

  it("includes both settled and debtTransfers slides when a party has both", () => {
    const wrapped = calculatePartyWrapped({
      expenses: [
        makeBill("e1", "Shinkansen", 20000, new Date(2026, 3, 10)),
        makeTransfer("t1", "Bizum", 4000, new Date(2026, 3, 12)),
        makeTransfer("t2", "Debt transfer to another party", 6000, new Date(2026, 3, 15)),
      ],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now,
    });

    const cards = buildWrappedShareCards({ wrapped, party, format });
    const ids = cards.map((card) => card.slideId);

    expect(ids).toContain("settled");
    expect(ids).toContain("debtTransfers");
    expect(ids.indexOf("debtTransfers")).toBe(ids.indexOf("settled") + 1);
    expect(cards.every((card, index) => card.slideIndex === index)).toBe(true);
  });

  it("shows only debtTransfers when a party moved debts between groups with no direct settlements", () => {
    const wrapped = calculatePartyWrapped({
      expenses: [
        makeBill("e1", "Shinkansen", 20000, new Date(2026, 3, 10)),
        makeTransfer("t1", "Transferencia de deuda a otro grupo", 10000, new Date(2026, 3, 15)),
      ],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now,
    });

    const ids = buildWrappedShareCards({ wrapped, party, format }).map((card) => card.slideId);

    expect(ids).not.toContain("settled");
    expect(ids).toContain("debtTransfers");
  });

  it("omits debtTransfers when a party has no cross-group transfers", () => {
    const wrapped = calculatePartyWrapped({
      expenses: [
        makeBill("e1", "Shinkansen", 20000, new Date(2026, 3, 10)),
        makeTransfer("t1", "Bizum", 10000, new Date(2026, 3, 12)),
      ],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now,
    });

    const ids = buildWrappedShareCards({ wrapped, party, format }).map((card) => card.slideId);

    expect(ids).toContain("settled");
    expect(ids).not.toContain("debtTransfers");
  });
});

describe("buildWrappedShareCards conditional countdown slide", () => {
  const party = { name: "Tokyo Trip", symbol: "🗼" };
  const format = createWrappedFormatters("en-US", "EUR");

  it("places the countdown slide directly before summary while the year is still in progress", () => {
    const wrapped = calculatePartyWrapped({
      expenses: [makeBill("e1", "Shinkansen", 20000, new Date(2026, 3, 10))],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now: new Date(2026, 11, 20, 17, 17, 41),
    });

    const cards = buildWrappedShareCards({ wrapped, party, format });
    const ids = cards.map((card) => card.slideId);

    expect(ids).toContain("countdown");
    expect(ids.indexOf("countdown")).toBe(ids.indexOf("summary") - 1);
    expect(cards.every((card, index) => card.slideIndex === index)).toBe(true);
  });

  it("omits the countdown slide once the year has ended", () => {
    const wrapped = calculatePartyWrapped({
      expenses: [makeBill("e1", "Shinkansen", 20000, new Date(2026, 3, 10))],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now: new Date(2027, 0, 1, 0, 0, 0),
    });

    const cards = buildWrappedShareCards({ wrapped, party, format });
    const ids = cards.map((card) => card.slideId);

    expect(ids).not.toContain("countdown");
    expect(ids.at(-1)).toBe("summary");
    expect(cards.every((card, index) => card.slideIndex === index)).toBe(true);
  });

  it("refreshes the countdown snapshot and share caption at export time", () => {
    const wrapped = calculatePartyWrapped({
      expenses: [makeBill("e1", "Shinkansen", 20000, new Date(2026, 3, 10))],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now: new Date(2026, 11, 31, 23, 59, 0),
    });

    const cards = buildWrappedShareCards({ wrapped, party, format });
    const countdown = cards.find((card) => card.slideId === "countdown");

    expect(countdown).toBeDefined();

    const exportTimeMs = new Date(2026, 11, 31, 23, 59, 50).getTime();
    const refreshed = refreshWrappedCountdownCard(countdown!, format, exportTimeMs);

    if (refreshed.visual.kind !== "countdown") {
      throw new Error("Expected countdown visual");
    }

    expect(refreshed.visual.capturedAtMs).toBe(exportTimeMs);

    const midnightMs = new Date(2027, 0, 1, 0, 0, 0).getTime();
    const completed = refreshWrappedCountdownCard(countdown!, format, midnightMs);

    expect(completed.headline).toBe("Happy 2027!");
    expect(completed.shareText).toContain("Happy 2027!");
    expect(completed.shareText).not.toContain("isn't over yet");
  });
});

describe("buildWrappedShareCards repayment vs open balance and peak month shares", () => {
  const trio = {
    alex: { id: "alex", name: "Alex" },
    blair: { id: "blair", name: "Blair" },
    casey: { id: "casey", name: "Casey" },
  } satisfies Record<string, PartyParticipant>;

  const party = { name: "Lisbon Crew", symbol: "🚋" };
  const format = createWrappedFormatters("en-US", "EUR");
  const now = new Date(2026, 11, 31);

  it("does not report a partially repaid group as settled until the remaining balance is paid", () => {
    const dinner: Expense = {
      id: "e1",
      name: "Dinner",
      paidAt: new Date(2026, 6, 10),
      paidBy: { alex: 9000 },
      shares: {
        alex: { type: "divide", value: 1 },
        blair: { type: "divide", value: 1 },
        casey: { type: "divide", value: 1 },
      },
      photos: [],
      __hash: "e1",
    };

    const partialRepay: Expense = {
      id: "t1",
      name: "Repayment",
      paidAt: new Date(2026, 6, 12),
      paidBy: { blair: 1000 },
      shares: { alex: { type: "exact", value: 1000 } },
      photos: [],
      isTransfer: true,
      transferKind: "settlement",
      __hash: "t1",
    };

    const partialWrapped = calculatePartyWrapped({
      expenses: [dinner, partialRepay],
      participants: trio,
      currentParticipantId: "alex",
      year: 2026,
      now,
    });

    const partialCards = buildWrappedShareCards({ wrapped: partialWrapped, party, format });
    const partialSettled = partialCards.find((card) => card.slideId === "settled");
    const partialSummary = partialCards.find((card) => card.slideId === "summary");

    expect(partialSettled?.headline).not.toBe("All squared up");
    expect(partialSettled?.headline).toBe("Still settling up");

    if (partialSettled?.visual.kind !== "settled") {
      throw new Error("Expected settled visual");
    }

    expect(partialSettled.visual.amount).toContain("10");
    expect(partialSettled.visual.stamp).toContain("50");

    if (partialSummary?.visual.kind !== "summary") {
      throw new Error("Expected summary visual");
    }

    expect(partialSummary.visual.stamp).toBe("Tab open · 2026");

    const fullWrapped = calculatePartyWrapped({
      expenses: [
        dinner,
        partialRepay,
        {
          ...partialRepay,
          id: "t2",
          paidBy: { blair: 2000 },
          shares: { alex: { type: "exact", value: 2000 } },
          __hash: "t2",
        },
        {
          ...partialRepay,
          id: "t3",
          paidBy: { casey: 3000 },
          shares: { alex: { type: "exact", value: 3000 } },
          __hash: "t3",
        },
      ],
      participants: trio,
      currentParticipantId: "alex",
      year: 2026,
      now,
    });

    const fullCards = buildWrappedShareCards({ wrapped: fullWrapped, party, format });
    const fullSettled = fullCards.find((card) => card.slideId === "settled");
    const fullSummary = fullCards.find((card) => card.slideId === "summary");

    expect(fullSettled?.headline).toBe("All squared up");

    if (fullSummary?.visual.kind !== "summary") {
      throw new Error("Expected summary visual");
    }

    expect(fullSummary.visual.stamp).toBe("2026 settled ✓");
  });

  it("displays the same share metric used to rank peak month participants, including a zero share", () => {
    const gift: Expense = {
      id: "e1",
      name: "Tickets for friends",
      paidAt: new Date(2026, 7, 5),
      paidBy: { alex: 9000 },
      shares: {
        blair: { type: "divide", value: 1 },
        casey: { type: "divide", value: 1 },
      },
      photos: [],
      __hash: "e1",
    };

    const wrapped = calculatePartyWrapped({
      expenses: [gift],
      participants: trio,
      currentParticipantId: "alex",
      year: 2026,
      now,
    });

    const cards = buildWrappedShareCards({ wrapped, party, format });
    const groupMonths = cards.find((card) => card.slideId === "groupMonths");

    if (groupMonths?.visual.kind !== "groupMonths") {
      throw new Error("Expected groupMonths visual");
    }

    expect(groupMonths.visual.topActive.map((row) => [row.participantId, row.value])).toEqual([
      ["blair", format.moneyRounded(4500)],
      ["casey", format.moneyRounded(4500)],
      ["alex", format.moneyRounded(0)],
    ]);
    expect(groupMonths.visual.topActive[2]?.ratio).toBe(0);
  });
});
