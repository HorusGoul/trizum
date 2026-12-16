import type { TimelineRow } from "#src/models/timeline.ts";

export type TimelineFilter = "all" | "payments" | "edits" | "deleted" | "people";

export function filterTimeline(rows: TimelineRow[], filter: TimelineFilter) {
  switch (filter) {
    case "all":
      return rows;
    case "edits":
      return rows.filter((row) => row.type === "expense.updated");
    case "deleted":
      return rows.filter((row) => row.type === "expense.deleted");
    case "people":
      return rows.filter((row) => row.type.startsWith("participant."));
    case "payments": {
      // Edits and restores lack transfer metadata. A creation or deletion on
      // an older page can identify a payment for the entire loaded history.
      const paymentIds = new Set<string>();

      for (const row of rows) {
        if (row.type === "expense.created" && row.transferKind) paymentIds.add(row.expenseId);

        if (row.type === "expense.deleted" && row.snapshot.isTransfer)
          paymentIds.add(row.expenseId);
      }

      return rows.filter((row) => "expenseId" in row && paymentIds.has(row.expenseId));
    }
  }
}
