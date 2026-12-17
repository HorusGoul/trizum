import {
  OpenFeature,
  ProviderEvents,
  useFlag,
  useOpenFeatureClient,
  type Client,
  type EvaluationDetails,
  type FlagValue,
  type JsonValue,
} from "@openfeature/react-sdk";
import { useMemo, useSyncExternalStore } from "react";
import { clientFeatureFlags } from "#src/lib/featureFlags/clientFlags.ts";
import { toRegistryFeatureFlagDetails } from "#src/lib/featureFlags/featureFlagsState.ts";
import type {
  FeatureFlagDefinition,
  FeatureFlagKey,
  FeatureFlagRegistry,
  FeatureFlagValue,
} from "#src/lib/featureFlags/registry.ts";
import { TrizumFeatureFlagsProvider } from "#src/lib/featureFlags/trizumFeatureFlagsProvider.ts";

/**
 * Typed hooks for one registry, read through the OpenFeature client of the
 * nearest `FeatureFlagsProvider`. They are OpenFeature's own React hooks with
 * the registry default, so OpenFeature hooks, readiness, error handling, and
 * update timing match a stock `useFlag` read of the same flag on every commit.
 * The one exception is the commit right after `key` changes, where a stock
 * hook still returns the previous key's details: these read the new key.
 * Values that don't fit the registry use the default; object values are
 * frozen, so copy one before changing it.
 */
export function createFeatureFlagHooks<Registry extends FeatureFlagRegistry>(registry: Registry) {
  function useFeatureFlagDetails<Key extends FeatureFlagKey<Registry>>(
    key: Key,
  ): EvaluationDetails<FeatureFlagValue<Registry[Key]>> {
    const definition = registry[key];
    const client = useOpenFeatureClient();

    // `useFlag` picks the typed client method from the default's type, which a key never changes.
    // SAFETY: Registry defaults are JSON literals declared with their definition's type.
    const { details } = useFlag(key, definition.defaultValue as JsonValue);

    // SAFETY: Validated against the definition of `key`, whose value type this is.
    return useMemo(
      () =>
        toRegistryFeatureFlagDetails(
          definition,
          // Right after `key` changes, `useFlag` still holds the previous key's details until its
          // effect evaluates the new key. Those belong to another definition, so `key` is read now.
          details.flagKey === key ? details : evaluate(client, key, definition),
        ),
      [client, definition, details, key],
    ) as EvaluationDetails<FeatureFlagValue<Registry[Key]>>;
  }

  function useFeatureFlag<Key extends FeatureFlagKey<Registry>>(
    key: Key,
  ): FeatureFlagValue<Registry[Key]> {
    return useFeatureFlagDetails(key).value;
  }

  return { useFeatureFlag, useFeatureFlagDetails };
}

function evaluate(
  client: Client,
  key: string,
  definition: FeatureFlagDefinition,
): EvaluationDetails<FlagValue> {
  switch (definition.type) {
    case "boolean":
      return client.getBooleanDetails(key, definition.defaultValue);
    case "number":
      return client.getNumberDetails(key, definition.defaultValue);
    case "string":
      return client.getStringDetails(key, definition.defaultValue);
    case "object":
      return client.getObjectDetails(key, definition.defaultValue);
  }
}

export const { useFeatureFlag, useFeatureFlagDetails } = createFeatureFlagHooks(clientFeatureFlags);

const PENDING_UPDATE_EVENTS = [
  ProviderEvents.Ready,
  ProviderEvents.ContextChanged,
  ProviderEvents.ConfigurationChanged,
];

/**
 * True while the nearest `FeatureFlagsProvider` has no evaluated snapshot yet and is still
 * waiting on the session or the first `/api/flags` response. Use this to avoid prematurely
 * redirecting deep links before the initial flag evaluation settles.
 */
export function useIsFeatureFlagsPending(): boolean {
  const client = useOpenFeatureClient();
  const domain = client.metadata.domain;

  return useSyncExternalStore(
    (onChange) => {
      const controller = new AbortController();

      for (const event of PENDING_UPDATE_EVENTS) {
        client.addHandler(event, onChange, { signal: controller.signal });
      }

      const provider = OpenFeature.getProvider(domain);

      const unsubscribeProvider =
        provider instanceof TrizumFeatureFlagsProvider
          ? provider.subscribePendingChange(onChange)
          : undefined;

      return () => {
        controller.abort();
        unsubscribeProvider?.();
      };
    },
    () => {
      const provider = OpenFeature.getProvider(domain);

      if (!(provider instanceof TrizumFeatureFlagsProvider)) return false;

      return provider.isEvaluationPending(OpenFeature.getContext(domain));
    },
    () => false,
  );
}
