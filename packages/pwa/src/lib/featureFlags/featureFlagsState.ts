import {
  ErrorCode,
  StandardResolutionReasons,
  type EvaluationDetails,
  type FlagValue,
} from "@openfeature/web-sdk";
import { createContext } from "react";
import type { FeatureFlagsResponse } from "../api/featureFlagsContract.ts";
import {
  parseFeatureFlagValue,
  type FeatureFlagDefinition,
  type FeatureFlagWireValue,
} from "./registry.ts";

export type RefreshFeatureFlags = () => Promise<FeatureFlagsResponse | void>;

/** Joins the provider's live request. Null until the session is known. */
export const RefreshFeatureFlagsContext = createContext<RefreshFeatureFlags | null>(null);

/**
 * Checks what the OpenFeature client returned for a registry flag. Any provider
 * can be bound to the domain, so a value of the wrong type or shape becomes the
 * registry default with `TYPE_MISMATCH`, and object values come back deeply
 * frozen. A failed evaluation always carries the registry default.
 */
export function toRegistryFeatureFlagDetails(
  definition: FeatureFlagDefinition,
  details: EvaluationDetails<FlagValue>,
): EvaluationDetails<FlagValue> {
  if (details.errorCode !== undefined || details.reason === StandardResolutionReasons.ERROR) {
    return {
      ...details,
      value: definition.defaultValue,
      reason: StandardResolutionReasons.ERROR,
      errorCode: details.errorCode ?? ErrorCode.GENERAL,
    };
  }

  // SAFETY: Anything that isn't a flag value fails the definition's validation below.
  const parsed = parseFeatureFlagValue(definition, details.value as FeatureFlagWireValue);

  if (!parsed.success) {
    return {
      flagKey: details.flagKey,
      flagMetadata: {},
      value: definition.defaultValue,
      reason: StandardResolutionReasons.ERROR,
      errorCode: ErrorCode.TYPE_MISMATCH,
    };
  }

  return parsed.value === details.value ? details : { ...details, value: parsed.value };
}

/**
 * Whether the app knows who is signed in. Without a remembered account, flags
 * evaluate as signed out only once the session check has finished and found
 * nobody; while it is loading, failed, or skipped because the device is
 * offline, the session is unknown and flags keep their defaults.
 */
export function getFeatureFlagsSession(session: {
  data: { user: { id: string } } | null | undefined;
  isSignedOut: boolean;
}) {
  const userId = session.data?.user.id;

  return {
    userId,
    sessionPending: userId === undefined && !session.isSignedOut,
  };
}
