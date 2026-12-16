import { expect, test } from "vite-plus/test";
import { expenseTransferKinds, type Expense } from "#src/models/expense.ts";
import {
  coalesceTimeline,
  expenseCreated,
  expenseDeleted,
  expenseSummary,
  timelineEntry,
} from "#src/models/timeline.ts";
import { filterTimeline } from "./timelineFilter.ts";

const expense: Expense = {
  id: "ordinary",
  name: "Payment",
  paidAt: new Date(),
  paidBy: { a: 1000 },
  shares: { b: { type: "divide", value: 1 } },
  photos: [],
  __hash: "",
};

test.each(expenseTransferKinds)(
  "Payments includes %s and its edits across pages",
  (transferKind) => {
    const payment = { ...expense, id: "payment", isTransfer: true, transferKind };

    const edit = timelineEntry({
      type: "expense.updated",
      expenseId: payment.id,
      name: payment.name,
      changes: { name: { before: "Transfer", after: payment.name } },
    });

    const recent = [edit, timelineEntry(expenseCreated(expense))];
    expect(filterTimeline(coalesceTimeline(recent), "payments")).toEqual([]);

    const creation = timelineEntry(expenseCreated(payment));
    const rows = coalesceTimeline([...recent, creation]);
    expect(filterTimeline(rows, "payments")).toEqual([rows[0], rows[2]]);
    expect(filterTimeline(rows, "edits")).toEqual([rows[0]]);
    expect(filterTimeline(rows, "all")).toEqual(rows);
  },
);

test("Payments identifies a legacy repayment and its restore from the deletion snapshot", () => {
  const legacy = { ...expense, id: "legacy", isTransfer: true };

  const rows = coalesceTimeline([
    timelineEntry({ type: "expense.restored", ...expenseSummary(legacy) }),
    timelineEntry(expenseDeleted(expense)),
    timelineEntry(expenseDeleted(legacy)),
    timelineEntry({ type: "participant.joined", participantId: "a", name: "Alex" }),
    timelineEntry(expenseCreated(legacy)),
  ]);

  expect(filterTimeline(rows, "payments")).toEqual([rows[0], rows[2], rows[4]]);
  expect(filterTimeline(rows, "deleted")).toEqual([rows[1], rows[2]]);
  expect(filterTimeline(rows, "people")).toEqual([rows[3]]);
});
