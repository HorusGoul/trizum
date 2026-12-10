import { defineFeatureFlags } from "./registry.ts";

/**
 * Flags only Worker code reads. Never add these to `clientFlags.ts`: the flags
 * route evaluates only `clientFeatureFlags`, so these never reach a client.
 *
 * This module has no Worker runtime imports, so the Flagship sync script can
 * read it from Node.
 */
export const serverFeatureFlags = defineFeatureFlags({});

export type ServerFeatureFlags = typeof serverFeatureFlags;
