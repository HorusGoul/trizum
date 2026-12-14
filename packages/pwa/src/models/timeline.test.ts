import { expect, test } from "vite-plus/test";
import { coalesceTimeline, type TimelineEntry } from "./timeline.ts";

function edit(
  actorId: string,
  minutes: number,
  before: string,
  after: string,
  coActorIds?: string[],
): TimelineEntry {
  return {
    id: String(minutes),
    at: new Date(minutes * 60000),
    type: "expense.updated",
    actorId,
    coActorIds,
    expenseId: "lunch",
    name: after,
    changes: { name: { before, after } },
  };
}

test("adjacent edits compose only within five minutes and with identical contributors", () => {
  const latest = edit("alice", 6, "Meal", "Dinner");
  const first = edit("alice", 1, "Lunch", "Meal");
  expect(coalesceTimeline([latest, first])).toMatchObject([
    { count: 2, changes: { name: { before: "Lunch", after: "Dinner" } } },
  ]);
  expect(coalesceTimeline([latest, edit("alice", 1, "Dinner", "Meal")])[0]).toMatchObject({
    count: 2,
    changes: {},
  });
  expect(coalesceTimeline([latest, edit("bob", 1, "Lunch", "Meal")])).toHaveLength(2);
  expect(coalesceTimeline([latest, edit("alice", 0, "Lunch", "Meal")])).toHaveLength(2);
  expect(coalesceTimeline([latest, edit("alice", 1, "Lunch", "Meal", ["bob"])])).toHaveLength(2);
  expect(
    coalesceTimeline([
      edit("bob", 6, "Meal", "Dinner", ["alice"]),
      edit("alice", 1, "Lunch", "Meal", ["bob"]),
    ]),
  ).toHaveLength(1);
  expect(latest).toMatchObject({ changes: { name: { before: "Meal", after: "Dinner" } } });
});
