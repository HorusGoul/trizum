import { Capacitor } from "@capacitor/core";
import { useLingui } from "@lingui/react";
import {
  NOOP_PROVIDER,
  OpenFeature,
  OpenFeatureProvider,
  ProviderEvents,
  ProviderStatus,
  type Client,
  type EvaluationContext,
  type Provider,
} from "@openfeature/react-sdk";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { FeatureFlagPlatform } from "#src/lib/api/featureFlagsContract.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import {
  getFeatureFlagsSession,
  RefreshFeatureFlagsContext,
  type RefreshFeatureFlags,
} from "#src/lib/featureFlags/featureFlagsState.ts";
import {
  FEATURE_FLAGS_DOMAIN,
  featureFlagsAppContextSchema,
  TrizumFeatureFlagsProvider,
  type FeatureFlagsAppContext,
} from "#src/lib/featureFlags/trizumFeatureFlagsProvider.ts";
import { listenForAppState } from "#src/lib/nativeAppLifecycle.ts";
import { trizumApiClient } from "#src/lib/trizumApiClient.ts";
import { listenForWebForeground, type ListenForWebForeground } from "#src/lib/webForeground.ts";

/** The provider can reuse recent flags. The update check always requests fresh ones. */
const FOREGROUND_REFRESH_INTERVAL_MS = 5 * 60_000;

let defaultProvider: TrizumFeatureFlagsProvider | undefined;

function getDefaultProvider() {
  defaultProvider ??= new TrizumFeatureFlagsProvider({
    evaluate: (request, signal) => trizumApiClient.featureFlags.evaluate(request, signal),
  });

  return defaultProvider;
}

const listenForNativeForeground: ListenForWebForeground = (listener) => {
  const handle = listenForAppState(({ isActive }) => {
    if (isActive) listener();
  });

  return () => {
    void handle.then((subscription) => subscription.remove());
  };
};

/** Evaluates feature flags for the signed-in account, the app's platform, version, and language. */
export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  const { sessionPending, userId } = getFeatureFlagsSession(useAppSession());
  const { i18n } = useLingui();

  return (
    <FeatureFlagsBoundary
      appVersion={import.meta.env.VITE_APP_VERSION}
      locale={i18n.locale}
      platform={featureFlagsAppContextSchema.shape.platform.parse(Capacitor.getPlatform())}
      sessionPending={sessionPending}
      userId={userId}
    >
      {children}
    </FeatureFlagsBoundary>
  );
}

/**
 * Registers `provider` for `domain` before its children mount, so their first
 * paint already reads cached flags. Every flag read, typed or stock, goes
 * through that domain's OpenFeature client, so all of them see the same
 * provider, context, and readiness on every commit.
 *
 * The provider is bound in a layout effect, never while rendering, so a render
 * React abandons before committing leaves no binding behind. The first pass
 * renders nothing; the binding effect then renders the children in the same
 * commit, before paint. A provider whose `initialize` is still pending stays
 * `NOT_READY` until that call settles, even if an earlier provider's resolves
 * first, and gets the latest context once it is ready. A provider that failed
 * with `PROVIDER_FATAL` is never revived by a context change.
 *
 * A new context, provider, or domain is applied in a layout effect. Until it
 * is, the boundary renders the children it last rendered, so a flag hook that
 * mounts with the change never evaluates against the previous binding. How a
 * new context reaches hooks depends on the provider's `onContextChange`:
 *
 * - Synchronous, as `TrizumFeatureFlagsProvider`'s is: OpenFeature emits
 *   `ContextChanged` while the context is applied, so every mounted hook and
 *   the new children render with it in the same task, before paint.
 * - Asynchronous: OpenFeature enters `RECONCILING` and emits `ContextChanged`
 *   only once all pending context changes settle (for overlapping async changes,
 *   `@openfeature/web-sdk` sets status back to `READY` when the first fulfills,
 *   or `ERROR` if it rejects, while holding `ContextChanged`—or `Error` if the
 *   last rejects—until all finish; no replay is emitted during reconciliation,
 *   and what hooks resolve meanwhile depends on the provider, since OpenFeature
 *   stores the new context as soon as `setContext` starts).
 *
 * A descendant that reads another React context, such as the locale, can
 * re-render, and mount a flag hook, before the change is applied, so the hook
 * first renders with the previous context. When the SDK emits `ContextChanged`
 * synchronously during that layout effect, OpenFeature's hooks subscribe after
 * the commit, when it was already emitted; the client this boundary provides
 * replays that missed SDK event to subscribers mounted in that same commit, so
 * they re-evaluate even offline. (OpenFeature also runs a `Ready` handler at
 * once for a ready provider, but the replay doesn't rely on that.)
 *
 * Unmounting unbinds the domain. Tests render it directly with their own
 * provider and domain.
 */
export function FeatureFlagsBoundary({
  appVersion,
  children,
  domain = FEATURE_FLAGS_DOMAIN,
  foregroundRefreshIntervalMs = FOREGROUND_REFRESH_INTERVAL_MS,
  listenForForeground = Capacitor.isNativePlatform()
    ? listenForNativeForeground
    : listenForWebForeground,
  locale,
  platform,
  provider = getDefaultProvider(),
  sessionPending,
  userId,
}: {
  appVersion?: string;
  children: ReactNode;
  domain?: string;
  foregroundRefreshIntervalMs?: number;
  listenForForeground?: ListenForWebForeground;
  locale?: string;
  platform: FeatureFlagPlatform;
  provider?: Provider;
  sessionPending: boolean;
  userId?: string;
}) {
  const context = useMemo(
    () => createContext({ appVersion, locale, platform, sessionPending, userId }),
    [appVersion, locale, platform, sessionPending, userId],
  );

  // The binding OpenFeature has for this boundary, once a layout effect registered it.
  const [applied, setApplied] = useState<{
    domain: string;
    provider: Provider;
    context: FeatureFlagsAppContext;
    /** The client hooks read the domain through. */
    client: Client;
    refresh: RefreshFeatureFlags | null;
  } | null>(null);

  const isApplied =
    applied !== null &&
    applied.domain === domain &&
    applied.provider === provider &&
    isSameContext(applied.context, context);

  // The children of the last render with an applied binding, shown again until a new one is applied.
  const [appliedChildren, setAppliedChildren] = useState(children);

  if (isApplied && appliedChildren !== children) setAppliedChildren(children);

  // The context to apply once a provider whose `initialize` is pending is ready.
  const latestContextRef = useRef(context);
  const contextChanges = useRef<ContextChanges>({ missedEvent: null });

  const bind = useEffectEvent(() => {
    let active = true;

    latestContextRef.current = context;

    // Waits for this provider's own `initialize`, never another provider's `Ready`.
    OpenFeature.setProviderAndWait(domain, provider, context).then(
      () => {
        if (
          active &&
          OpenFeature.getProvider(domain) === provider &&
          OpenFeature.getClient(domain).providerStatus === ProviderStatus.READY
        ) {
          // Asynchronous continuation: all mounted hooks have already subscribed,
          // so any `ContextChanged` emitted here reaches them directly without replay.
          applyContext(domain, provider, latestContextRef.current);
        }
      },
      () => {
        // OpenFeature already set the `ERROR` or `FATAL` status that hooks report.
      },
    );

    return () => {
      active = false;
    };
  });

  useLayoutEffect(() => {
    const unbind = bind();
    const changes = contextChanges.current;

    return () => {
      unbind();
      changes.missedEvent = null;
      // Unbound first, so clearing the context doesn't reach the provider as a context change.
      OpenFeature.setProvider(domain, NOOP_PROVIDER);
      void OpenFeature.clearContext(domain);
    };
  }, [domain, provider]);

  useLayoutEffect(() => {
    latestContextRef.current = context;

    const status = OpenFeature.getClient(domain).providerStatus;

    // OpenFeature marks a provider ready whenever its context is set, so a provider still
    // initializing gets the latest context once it is ready, and a fatal one is never revived.
    if (
      status !== ProviderStatus.NOT_READY &&
      status !== ProviderStatus.FATAL &&
      !isSameContext(OpenFeature.getContext(domain), context)
    ) {
      const emitted = setContextAndCaptureSyncEvent(domain, context);

      if (emitted) contextChanges.current.missedEvent = emitted;
    }

    // Renders the new children in this commit, before paint, now that OpenFeature has the binding.
    // eslint-disable-next-line react/set-state-in-effect -- The binding must be applied before the children that read it render.
    setApplied((current) =>
      current !== null &&
      current.domain === domain &&
      current.provider === provider &&
      isSameContext(current.context, context)
        ? current
        : {
            domain,
            provider,
            context,
            refresh:
              provider instanceof TrizumFeatureFlagsProvider && !context.sessionPending
                ? () => provider.refresh(OpenFeature.getContext(domain))
                : null,
            client:
              current?.domain === domain
                ? current.client
                : createBoundaryClient(domain, contextChanges),
          },
    );
  }, [context, domain, provider]);

  useEffect(() => {
    // Every hook that mounted during this commit has subscribed by now: parents' effects run last.
    contextChanges.current.missedEvent = null;
  });

  useEffect(() => {
    if (!(provider instanceof TrizumFeatureFlagsProvider)) return;

    const refresh = () => {
      void provider.refresh(OpenFeature.getContext(domain), {
        maxAgeMs: foregroundRefreshIntervalMs,
      });
    };

    // An offline request may still be out when the network returns; retry once it fails.
    const refreshOnline = () => {
      void provider.refresh(OpenFeature.getContext(domain), {
        maxAgeMs: foregroundRefreshIntervalMs,
        retryOnInFlightFailure: true,
      });
    };

    const stopListeningForForeground = listenForForeground(refresh);

    if (typeof window === "undefined") return stopListeningForForeground;

    // Flags that failed to load offline would otherwise wait for the next foreground.
    window.addEventListener("online", refreshOnline);

    return () => {
      stopListeningForForeground();
      window.removeEventListener("online", refreshOnline);
    };
  }, [domain, foregroundRefreshIntervalMs, listenForForeground, provider]);

  // Nothing is bound until the first layout effect, which renders the children before paint.
  if (applied === null) return null;

  return (
    <OpenFeatureProvider client={applied.client}>
      <RefreshFeatureFlagsContext value={applied.refresh}>
        {isApplied ? children : appliedChildren}
      </RefreshFeatureFlagsContext>
    </OpenFeatureProvider>
  );
}

/** A synchronous `ContextChanged` SDK event emitted during this commit's layout effect. */
interface ContextChanges {
  missedEvent: Parameters<Parameters<Client["addHandler"]>[1]>[0] | null;
}

/**
 * The domain's OpenFeature client, unchanged except that a `ContextChanged`
 * handler registered during the same commit as a synchronous SDK `ContextChanged`
 * event receives that event at once, so a hook that rendered with the previous
 * context re-evaluates. Asynchronous reconciliation (`RECONCILING`) and later
 * commits never trigger a replay.
 */
function createBoundaryClient(domain: string, contextChanges: RefObject<ContextChanges>): Client {
  const client = OpenFeature.getClient(domain);

  const addHandler: Client["addHandler"] = (event, handler, options) => {
    client.addHandler(event, handler, options);

    const missedEvent = contextChanges.current.missedEvent;

    if (
      event === ProviderEvents.ContextChanged &&
      missedEvent !== null &&
      options?.signal?.aborted !== true
    ) {
      handler(missedEvent);
    }
  };

  // Everything else is the client's own, inherited.
  // SAFETY: The object inherits every member of `client` and overrides only `addHandler`.
  return Object.create(client, {
    // Configurable, as OpenFeature's React provider wraps the client in a proxy.
    addHandler: { value: addHandler, configurable: true, writable: true },
  }) as Client;
}

/** Calls `setContext` and returns the SDK's `ContextChanged` payload only if it fired synchronously. */
function setContextAndCaptureSyncEvent(domain: string, context: FeatureFlagsAppContext) {
  const client = OpenFeature.getClient(domain);
  const controller = new AbortController();
  let emitted: ContextChanges["missedEvent"] = null;

  client.addHandler(
    ProviderEvents.ContextChanged,
    (details) => {
      emitted = details;
    },
    { signal: controller.signal },
  );

  try {
    void OpenFeature.setContext(domain, context);
  } finally {
    controller.abort();
  }

  return emitted;
}

/** Sets `context` on a ready provider, or, when it is already set, starts our provider's refresh. */
function applyContext(domain: string, provider: Provider, context: FeatureFlagsAppContext) {
  if (isSameContext(OpenFeature.getContext(domain), context)) {
    // Our provider refreshes on context changes; on mount, or once it replaces another, it starts here.
    if (provider instanceof TrizumFeatureFlagsProvider) void provider.refresh(context);

    return;
  }

  void OpenFeature.setContext(domain, context);
}

function isSameContext(left: EvaluationContext, right: FeatureFlagsAppContext) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function createContext(context: {
  appVersion?: string;
  locale?: string;
  platform: FeatureFlagPlatform;
  sessionPending: boolean;
  userId?: string;
}): FeatureFlagsAppContext {
  return featureFlagsAppContextSchema.parse(context);
}
