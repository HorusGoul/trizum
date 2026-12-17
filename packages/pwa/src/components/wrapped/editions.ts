import { lazy, type ComponentType } from "react";
import type { ClientFeatureFlags } from "#src/lib/featureFlags/clientFlags.ts";
import type { FeatureFlagKey, FeatureFlagValue } from "#src/lib/featureFlags/registry.ts";

type BooleanClientFeatureFlagKey = {
  [Key in FeatureFlagKey<ClientFeatureFlags>]: FeatureFlagValue<
    ClientFeatureFlags[Key]
  > extends boolean
    ? Key
    : never;
}[FeatureFlagKey<ClientFeatureFlags>];

export interface WrappedEditionProps {
  initialSlide: number;
  startPaused: boolean;
}

export interface WrappedEditionConfig {
  year: number;
  flag: BooleanClientFeatureFlagKey;
  Component: ComponentType<WrappedEditionProps>;
}

const PartyWrapped2026View = lazy(() =>
  import("./2026/PartyWrappedView.tsx").then((module) => ({
    default: module.PartyWrappedView,
  })),
);

/**
 * Registry of Wrapped editions, isolated by year so older editions keep their original
 * visual language and slide set forever while new years can ship a completely fresh design.
 */
export const WRAPPED_EDITIONS = {
  2026: {
    year: 2026,
    flag: "wrapped2026",
    Component: PartyWrapped2026View,
  },
} as const satisfies Record<number, WrappedEditionConfig>;

export type WrappedEditionYear = keyof typeof WRAPPED_EDITIONS;

export const LATEST_WRAPPED_YEAR: WrappedEditionYear = 2026;

export const LATEST_WRAPPED_EDITION = WRAPPED_EDITIONS[LATEST_WRAPPED_YEAR];

const EDITION_LIST: readonly WrappedEditionConfig[] = Object.values(WRAPPED_EDITIONS);

/** Resolves a route `$year` segment (e.g. `"2026"`) to its registered edition, if any. */
export function getWrappedEdition(rawYear: string): WrappedEditionConfig | null {
  return EDITION_LIST.find((edition) => String(edition.year) === rawYear) ?? null;
}
