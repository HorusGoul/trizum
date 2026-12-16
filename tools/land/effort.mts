/// <reference types="node" />

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Touch = {
  prs: number[];
  actor: "human";
  kind: "decision" | "work" | "repetition";
  seconds: number;
  interrupted: boolean;
};

type Observation = {
  merged: number[];
  complete: boolean;
  events: (Touch | { actor: "agent" | "bot" | "unknown" })[];
};

// A stack is observed together so one shared action costs time only once.
export function measure(observations: Observation[]) {
  const submitted = new Set<number>();
  const touched = new Set<number>();
  let observed = 0;
  let interruptions = 0;
  let seconds = 0;
  const counts = { decision: 0, work: 0, repetition: 0 };

  for (const { merged, complete, events } of observations) {
    assert(Array.isArray(merged) && merged.length && Array.isArray(events));

    for (const pr of merged) {
      assert(Number.isSafeInteger(pr) && pr > 0 && !submitted.has(pr), "Invalid or duplicate PR");
      submitted.add(pr);
    }

    if (complete !== true || events.some((event) => event.actor === "unknown")) continue;
    observed += merged.length;

    for (const event of events) {
      if (event.actor === "agent" || event.actor === "bot") continue;
      assert(event.actor === "human" && Object.hasOwn(counts, event.kind));
      assert(
        Number.isFinite(event.seconds) && event.seconds >= 0,
        "Missing or invalid active time",
      );
      assert(event.interrupted === true || event.interrupted === false);
      assert(Array.isArray(event.prs) && event.prs.length);

      for (const pr of event.prs) {
        assert(merged.includes(pr), "Touch outside observation");
        touched.add(pr);
      }

      counts[event.kind]++;
      seconds += event.seconds;

      if (event.kind === "repetition" && event.interrupted) interruptions++;
    }
  }

  const touches = counts.decision + counts.work + counts.repetition;

  return {
    submitted: submitted.size,
    observed,
    excluded: submitted.size - observed,
    counts,
    seconds,
    per100: observed
      ? {
          touches: (100 * touches) / observed,
          avoidableInterruptions: (100 * interruptions) / observed,
          handsOnMinutes: (100 * seconds) / 60 / observed,
        }
      : null,
    noExtraInterventionFraction: observed ? (observed - touched.size) / observed : null,
  };
}

if (import.meta.main) {
  const observations: Observation[] = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(measure(observations), null, 2) + "\n");
}
