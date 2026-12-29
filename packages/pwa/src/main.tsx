import { initializeAppearance } from "./lib/appearance.ts";
import { beginLaunch, consumeLaunch } from "#src/components/onboarding/launch.ts";
import type { ExternalHref } from "#src/lib/externalHref.ts";
import { optionalNonemptySearchTextSchema } from "./lib/routerSearch.ts";
import type {} from "./lib/testing/browserHarnessApi.ts";
import * as ReactDOM from "react-dom/client";
import { Repo } from "@automerge/automerge-repo"; // inits automerge
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { BrowserWebSocketClientAdapter } from "@automerge/automerge-repo-network-websocket";
import { createRecoveringStorage } from "./lib/recoveringStorage.ts";
import {
  RouterProvider,
  createBrowserHistory,
  createRouter,
  type NavigateOptions,
  type ParsedLocation,
  type ToOptions,
  type RegisteredRouter,
  type RouterHistory,
  type AnyRouter,
} from "@trizum/router";
import { createStack, onBackTargetsChange, topBackTarget } from "@trizum/router/stack";
import { AppStack, type AppStackMotion } from "./stack/AppStack.tsx";
import { StackAppShell } from "./stack/StackAppShell.tsx";
import { connectAndroidBackGesture } from "./stack/nativeBackGesture.ts";
import { parseAppSearch, stringifyAppSearch, type AppSearch } from "./lib/routerSearch.ts";
import {
  initializeAnalytics,
  bindAnalytics,
  trackPage,
  captureAnalyticsCampaign,
} from "./lib/analytics.ts";
import { getTelemetryId, sentryTelemetryIntegration } from "./lib/telemetry.ts";
import "./index.css";
import { I18nProvider } from "@lingui/react";
import { PwaUIProvider } from "./components/PwaUIProvider.js";
import { createSheetNavigation } from "./lib/sheetNavigation.ts";
import { Toaster } from "@trizum/ui/Toaster";
import { initializeI18n } from "./lib/i18n.js";
// Import the generated route tree
import { routeTree } from "./routeTree.gen.js";
import { UpdateController } from "./components/UpdateController.tsx";
import { MediaGalleryController } from "@trizum/ui/MediaGalleryController";
import { usePartyList } from "./hooks/usePartyList.ts";
import { RepoContext } from "./lib/automerge/RepoContext.ts";
import { SafeArea } from "capacitor-plugin-safe-area";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { UpdateControllerNative } from "./components/UpdateControllerNative.tsx";
import { ForcedUpdateGate } from "./components/ForcedUpdateGate.tsx";
import { PremiumProvider } from "./components/PremiumProvider.tsx";
import { FeatureFlagsProvider } from "./components/FeatureFlagsProvider.tsx";
import { useEffect } from "react";
import { SplashScreen } from "@capacitor/splash-screen";
import * as Sentry from "@sentry/react";
import { getSentrySink } from "@logtape/sentry";
import { sentryDocumentIdRedaction, sentryLoggerConfig } from "@trizum/logging/sentry";
import { isNonNull } from "./lib/isNonNull.ts";
import { configurePwaLogging, getLogger } from "./lib/log.ts";
import { appWorker, initializeAppWorker } from "./lib/appWorker/client.ts";
import { getAutomergeWssUrl, getIsAutomergeOfflineOnly } from "./lib/automergeSyncConfig.ts";
import { resolveNativeDeepLink } from "./lib/nativeDeepLinks.ts";
import { connectNativeRefreshRate } from "./lib/nativeRefreshRate.ts";
import {
  preventDuplicateHistoryEntries,
  pushHistoryWithoutDuplicateEntry,
} from "./lib/navigationHistory.ts";
import { createPartyFromMigrationData, type MigrationData } from "./models/migration.ts";
import type { Party } from "./models/party.ts";
import {
  createInactivePartyListState,
  readPartyListState,
  seedPartyListState,
  type InternalPartyListSeed,
} from "./lib/testing/browserHarness.ts";

const initialUrl = new URL(window.location.href);

initializeAppearance();

beginLaunch(initialUrl);

const isProduction = import.meta.env.MODE === "production";
const shouldInitializeSentry = isProduction && import.meta.env.VITE_APP_DISABLE_SENTRY !== "true";

if (shouldInitializeSentry) {
  Sentry.init({
    ...sentryDocumentIdRedaction,
    dsn: "https://379ed68929ca4667e3466293189544a6@o524893.ingest.us.sentry.io/4510504067268608",
    integrations: [
      // eslint-disable-next-line import/namespace
      Sentry.browserTracingIntegration(),
      // eslint-disable-next-line import/namespace
      Sentry.browserProfilingIntegration(),
      ...sentryDocumentIdRedaction.integrations,
      sentryTelemetryIntegration,
    ],
    tracesSampleRate: 1,
    profileSessionSampleRate: 1,
    profileLifecycle: "trace",
    tracePropagationTargets: ["localhost", /trizum\.app/],
    environment: import.meta.env.MODE,
    enableLogs: true,
  });

  configurePwaLogging({
    getContext: () => ({ telemetryId: getTelemetryId() }),
    lowestLevel: "info",
    extraSinks: {
      sentry: getSentrySink(),
    },
    extraLoggers: [sentryLoggerConfig],
  });
} else {
  configurePwaLogging({
    getContext: () => ({ telemetryId: getTelemetryId() }),
    lowestLevel: isProduction ? "info" : "debug",
  });
}

// Initialize i18n
const i18n = initializeI18n();

// Register the router instance for type safety
declare module "@trizum/router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

type Routes = NonNullable<ToOptions["to"]>;

type Href = {
  [To in Routes]: ToOptions<RegisteredRouter, string, To>;
}[Routes];

declare module "react-aria-components" {
  interface RouterConfig {
    href: Href | ExternalHref;
    routerOptions: Omit<NavigateOptions<RegisteredRouter>, keyof ToOptions<RegisteredRouter>>;
  }
}

const WSS_URL = getAutomergeWssUrl();
const isOfflineOnly = getIsAutomergeOfflineOnly(initialUrl.href);
const logger = getLogger("main");

type CalculatorSearchLocation = Pick<ParsedLocation<AppSearch>, "search">;

function hasCalculatorSearch(location: CalculatorSearchLocation | undefined) {
  const calculator = location?.search.calculator;

  return optionalNonemptySearchTextSchema.parse(calculator) !== undefined;
}

function shouldPreserveCalculatorSearchScroll({
  fromLocation,
  hashChanged,
  pathChanged,
  toLocation,
}: {
  fromLocation?: ParsedLocation;
  hashChanged: boolean;
  pathChanged: boolean;
  toLocation: ParsedLocation;
}) {
  return (
    !pathChanged &&
    !hashChanged &&
    (hasCalculatorSearch(fromLocation) || hasCalculatorSearch(toLocation))
  );
}

// Create automerge repository
const repo = new Repo({
  storage: createRecoveringStorage(),
  network: [isOfflineOnly ? null : new BrowserWebSocketClientAdapter(WSS_URL)].filter(isNonNull),
});

const deferredPartyListImports = new Map<DocumentId, Uint8Array>();

const workerInitialization = initializeAppWorker({
  repo,
  wssUrl: WSS_URL,
  isOfflineOnly,
});

void workerInitialization.catch((error) => {
  logger.error("Failed to initialize app worker", { error });
});

// For internal use only, like UI testing or screenshots
window.__internal_createPartyFromMigrationData = async (data: MigrationData) => {
  const partyId = await createPartyFromMigrationData({
    repo,
    data,
    importAttachments: false,
  });

  await repo.flush();

  return partyId;
};

window.__internal_createDeferredPartyListState = async (seed: InternalPartyListSeed) => {
  const detachedRepo = new Repo({ network: [] });
  const result = createInactivePartyListState({ repo: detachedRepo, seed });
  const binary = await detachedRepo.export(result.partyListId);
  await detachedRepo.shutdown();

  if (!binary) {
    throw new Error("Expected the deferred party list to be exportable");
  }

  deferredPartyListImports.set(result.partyListId, binary);

  return result;
};

if (import.meta.env.VITE_E2E_HARNESS === "true") {
  const { installPartyBoostBrowserSeed } = await import("../e2e/harness/partyBoostBrowserSeed");
  installPartyBoostBrowserSeed(repo);

  let initialWorkerStatus = "pending";

  void workerInitialization.then(
    () => {
      initialWorkerStatus = "ready";
    },
    () => {
      initialWorkerStatus = "failed";
    },
  );

  // Inspect existing handles only. Opening missing documents could change the sync under test.
  window.__internal_getBalanceDocumentStates = (partyId) => {
    const handle = partyId ? repo.handles[partyId] : undefined;
    // SAFETY: The fixture passes the party ID returned by createPartyFromMigrationData.
    const party = handle?.isReady() ? (handle.doc() as Party) : undefined;

    return {
      initialWorkerStatus,
      connectedPeers: repo.peers.length,
      party: handle?.state ?? "missing",
      chunks: (party?.chunkRefs ?? []).map(({ chunkId, balancesId }) => ({
        expenses: repo.handles[chunkId]?.state ?? "missing",
        balances: repo.handles[balancesId]?.state ?? "missing",
      })),
    };
  };
}

window.__internal_getDocumentState = (documentId: DocumentId) => {
  return repo.handles[documentId]?.state;
};

window.__internal_releaseDeferredPartyListState = (partyListId: DocumentId) => {
  const binary = deferredPartyListImports.get(partyListId);

  if (!binary) {
    throw new Error(`No deferred party list found for ${partyListId}`);
  }

  repo.import(binary, { docId: partyListId });
  deferredPartyListImports.delete(partyListId);
};

window.__internal_seedPartyListState = async (seed: InternalPartyListSeed) => {
  return seedPartyListState({
    repo,
    seed,
  });
};

window.__internal_readPartyListState = async () => {
  return readPartyListState({
    repo,
  });
};

window.__internal_recalculatePartyBalances = async (partyId: Party["id"]) => {
  return appWorker.recalculateBalances(partyId);
};

// Create a new router instance
const sheetNavigation = createSheetNavigation(() =>
  preventDuplicateHistoryEntries(createBrowserHistory()),
);

const history = sheetNavigation.history;

function createAppRouter(history: RouterHistory) {
  const created = createRouter({
    parseSearch: parseAppSearch,
    stringifySearch: stringifyAppSearch,
    routeTree,
    history,
    context: { repo },
    defaultGcTime: 0,
    defaultStaleTime: Infinity,
  });

  created.subscribe("onBeforeNavigate", (event) => {
    if (shouldPreserveCalculatorSearchScroll(event)) {
      // Browser back/forward does not carry the calculator's resetScroll: false option.
      created._scroll.next = false;
    }
  });

  return created;
}

// The app navigates as a stack of screens, one router per screen. An overlay kept in the URL
// of the same screen (calculator, gallery, scanner) pushes a history entry without leaving
// the screen: the stack's default, which compares pathnames.
const stack = createStack({ history, createRouter: createAppRouter });

if (import.meta.env.VITE_E2E_HARNESS === "true") {
  window.__internal_beginSheetBackGesture = sheetNavigation.beginBackGesture;
  window.__internal_getStackState = () => {
    const { top, transition, leaving } = stack.getSnapshot();

    return {
      topId: top.id,
      topPathname: top.location.pathname,
      openSheetCount: sheetNavigation.openSheetCount,
      isLoading: top.router.state.isLoading,
      isTransitioning: transition !== undefined || leaving !== undefined,
    };
  };
}

/** The router of the screen the user is looking at. */
function getActiveRouter() {
  return stack.getSnapshot().top.router;
}

/**
 * Screens move, and a back gesture can peek the one below, only in the native apps. In a
 * browser they swap at once: its own back gestures and buttons already navigate, and a
 * second animation under them would fight theirs. A dev server can turn motion on to work
 * on it in a desktop browser.
 */
const hasStackMotion =
  Capacitor.isNativePlatform() ||
  (import.meta.env.DEV && import.meta.env.VITE_STACK_MOTION === "true");

const stackMotion: AppStackMotion | undefined = hasStackMotion
  ? {
      transitionStyle: Capacitor.getPlatform() === "android" ? "android" : "ios",
      edgeSwipe: Capacitor.getPlatform() !== "android",
      beginSheetGesture: sheetNavigation.beginBackGesture,
      backWithoutTarget: () => getActiveRouter().back(),
      hasOpenSheets: sheetNavigation.hasOpenSheets,
      // The debug panel exists only on the dev server, never in a build.
      debugPanel: !import.meta.env.DEV
        ? "off"
        : Capacitor.isNativePlatform()
          ? "collapsed"
          : "open",
      // Android only: the system back gesture drives the app's back gesture.
      connectNativeGesture:
        Capacitor.getPlatform() === "android"
          ? (backGesture) =>
              connectAndroidBackGesture({
                backGesture,
                // When Back would leave the app, the system takes it and previews the home screen.
                canHandleBack: () =>
                  Boolean(topBackTarget()) || sheetNavigation.hasOpenSheets() || stack.canGoBack(),
                onChange: (listener) => {
                  const unsubscribeTargets = onBackTargetsChange(listener);
                  const unsubscribeStack = stack.subscribe(listener);
                  const unsubscribeSheets = sheetNavigation.onSheetsChange(listener);

                  return () => {
                    unsubscribeTargets();
                    unsubscribeStack();
                    unsubscribeSheets();
                  };
                },
              })
          : undefined,
    }
  : undefined;

initializeAnalytics(Object.values(getActiveRouter().routesById).map((route) => route.fullPath));

let UpdateControllerComponent = UpdateController;

if (Capacitor.isNativePlatform()) {
  UpdateControllerComponent = UpdateControllerNative;
  const handledNativeOpenUrls = new Set<string>();

  function handleNativeOpenUrl(rawUrl: string) {
    consumeLaunch();

    if (handledNativeOpenUrls.has(rawUrl)) {
      return;
    }

    handledNativeOpenUrls.add(rawUrl);
    window.setTimeout(() => handledNativeOpenUrls.delete(rawUrl), 1_000);

    void resolveNativeDeepLink(rawUrl).then(({ href }) => {
      if (href) {
        captureAnalyticsCampaign(new URL(href, window.location.origin).search);
        pushHistoryWithoutDuplicateEntry(history, href);
      }
    });
  }

  void SafeArea.getSafeAreaInsets().then(({ insets }) => {
    for (const [key, value] of Object.entries(insets)) {
      document.documentElement.style.setProperty(`--safe-area-inset-${key}`, `${value}px`);
    }
  });

  void SafeArea.addListener("safeAreaChanged", ({ insets }) => {
    for (const [key, value] of Object.entries(insets)) {
      document.documentElement.style.setProperty(`--safe-area-inset-${key}`, `${value}px`);
    }
  });

  void App.addListener("appUrlOpen", (event) => {
    handleNativeOpenUrl(event.url);
  });

  void App.getLaunchUrl().then((launchUrl) => {
    if (launchUrl?.url) {
      handleNativeOpenUrl(launchUrl.url);
    }
  });
}

// Render the app
const rootElement = document.getElementById("root")!;

if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <I18nProvider i18n={i18n}>
      <PwaUIProvider modalSheetNavigation={sheetNavigation}>
        <FeatureFlagsProvider>
          <UpdateControllerComponent>
            <RepoContext value={repo}>
              <MediaGalleryController>
                <PremiumProvider>
                  <InnerWrap>
                    {/* Inside InnerWrap so analytics stays bound while the app is replaced. */}
                    <ForcedUpdateGate>
                      <StackAppShell coordinator={stack}>
                        <AppStack
                          stack={stack}
                          motion={stackMotion}
                          renderScreen={(entry) => <RouterProvider router={entry.router} />}
                        />
                      </StackAppShell>
                    </ForcedUpdateGate>
                  </InnerWrap>
                </PremiumProvider>
                <Toaster />
              </MediaGalleryController>
            </RepoContext>
          </UpdateControllerComponent>
        </FeatureFlagsProvider>
      </PwaUIProvider>
    </I18nProvider>,
  );
}

function InnerWrap({ children }: { children: React.ReactNode }) {
  // Initialize the party list to set the locale and other
  // settings on bootstrap.
  const { partyListHandle } = usePartyList();

  useEffect(() => connectNativeRefreshRate(), []);

  useEffect(() => {
    return bindAnalytics(partyListHandle, () => getActiveRouter().state.location.pathname);
  }, [partyListHandle]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void SplashScreen.hide();
    }
  }, []);

  return <>{children}</>;
}
