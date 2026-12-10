import { OpenFeature, ProviderEvents, useOpenFeatureClient } from "@openfeature/react-sdk";
import { useSyncExternalStore } from "react";
import {
  ANONYMOUS_ID_KEY,
  TrizumFeatureFlagsProvider,
} from "#src/lib/featureFlags/trizumFeatureFlagsProvider.ts";

const UPDATE_EVENTS = [
  ProviderEvents.Ready,
  ProviderEvents.ContextChanged,
  ProviderEvents.ConfigurationChanged,
];

/**
 * The targeting key Flagship rules see for this device, such as `user:<id>`
 * or `anon:<key>`, read from the nearest `FeatureFlagsProvider`. `undefined`
 * if no account or device key is used for targeting.
 */
export function useFeatureFlagTargetingKey() {
  const client = useOpenFeatureClient();
  const domain = client.metadata.domain;

  return useSyncExternalStore(
    (onChange) => {
      const controller = new AbortController();

      for (const event of UPDATE_EVENTS) {
        client.addHandler(event, onChange, { signal: controller.signal });
      }

      window.addEventListener(
        "storage",
        ({ key }) => {
          if (key === ANONYMOUS_ID_KEY || key === null) onChange();
        },
        { signal: controller.signal },
      );

      return () => controller.abort();
    },
    () => {
      const provider = OpenFeature.getProvider(domain);

      if (!(provider instanceof TrizumFeatureFlagsProvider)) return undefined;

      return provider.getTargetingKey(OpenFeature.getContext(domain));
    },
  );
}
