import { i18n } from "@lingui/core";
import { describe, expect, it } from "vite-plus/test";
import { calculatePartyWrapped } from "#src/lib/partyWrapped.ts";
import type { Expense } from "#src/models/expense.ts";
import type { PartyParticipant } from "#src/models/party.ts";
import { buildWrappedShareCards, createWrappedFormatters } from "./wrappedContent.ts";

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
});
