/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import { measure } from "./effort.mts";

void test("one shared interruption costs time once but touches both layers", () => {
  const result = measure([
    {
      merged: [1, 2],
      complete: true,
      events: [
        { actor: "human", prs: [1, 2], kind: "repetition", interrupted: true, seconds: 15 },
        { actor: "human", prs: [1], kind: "decision", interrupted: true, seconds: 45 },
        { actor: "human", prs: [1], kind: "work", interrupted: false, seconds: 60 },
        { actor: "human", prs: [2], kind: "repetition", interrupted: false, seconds: 60 },
      ],
    },
    { merged: [3], complete: true, events: [{ actor: "bot" }, { actor: "agent" }] },
    { merged: [4], complete: true, events: [] },
    { merged: [5], complete: false, events: [] },
    { merged: [6], complete: true, events: [{ actor: "unknown" }] },
  ]);

  assert.deepEqual(result, {
    submitted: 6,
    observed: 4,
    excluded: 2,
    counts: { decision: 1, work: 1, repetition: 2 },
    seconds: 180,
    per100: { touches: 100, avoidableInterruptions: 25, handsOnMinutes: 75 },
    noExtraInterventionFraction: 0.5,
  });
});

void test("no coverage yields no estimate, and invalid samples fail closed", () => {
  const row = { merged: [1], complete: false, events: [] };
  assert.equal(measure([row]).per100, null);
  assert.equal(measure([]).noExtraInterventionFraction, null);
  assert.throws(() => measure([row, row]), /duplicate PR/);
  assert.throws(
    () =>
      measure([
        {
          ...row,
          complete: true,
          events: [{ actor: "human", prs: [1], kind: "work", seconds: NaN, interrupted: false }],
        },
      ]),
    /active time/,
  );
});
