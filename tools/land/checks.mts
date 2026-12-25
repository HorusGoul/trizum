/// <reference types="node" />

// Checks that .mergify.yml does not require, so a failure never blocks queueing.
// Name a check only after confirming it is absent from `queue_conditions`.
export const informationalChecks = new Set(["Visual parity with main"]);
