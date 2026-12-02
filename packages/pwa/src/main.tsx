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
} from "@tanstack/react-router";
import { createStackCoordinator } from "./prototypes/stackNavigator/stackCoordinator.ts";
import { StackHost } from "./prototypes/stackNavigator/StackHost.tsx";
import { StackAppShell } from "./prototypes/stackNavigator/StackAppShell.tsx";
import { connectAndroidBackGesture } from "./prototypes/stackNavigator/nativeBackGesture.ts";
import type { BackGesture } from "./prototypes/stackNavigator/backGesture.ts";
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
import { PremiumProvider } from "./components/PremiumProvider.tsx";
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
import {
  preventDuplicateHistoryEntries,
  pushHistoryWithoutDuplicateEntry,
  shouldNavigateToPartyListOnNativeBack,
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
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }

  // PROTOTYPE: how the stack navigator presents a route's entry.
  interface StaticDataRouteOption {
    presentation?: () => "modal" | "screen";
    background?: string;
  }
}

type Routes = NonNullable<ToOptions["to"]>;

type Href = {
  [To in Routes]: ToOptions<RegisteredRouter, string, To>;
}[Routes];

declare module "react-aria-components" {
  interface RouterConfig {
    href: Href;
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

void initializeAppWorker({
  repo,
  wssUrl: WSS_URL,
  isOfflineOnly,
}).catch((error) => {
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

// PROTOTYPE (throwaway): `?stackProto=1` swaps the single router for the stack
// navigator in ./prototypes/stackNavigator. `?stackProto=0` turns it off again.
const stackProtoParam = initialUrl.searchParams.get("stackProto");

if (stackProtoParam) localStorage.setItem("__PROTOTYPE_stackNavigator", stackProtoParam);

// The native wrappers cannot pass the URL flag. On this prototype branch they
// run the stack navigator by default, so a store test build exercises it; a
// dev-server env var turns it on for every other client. `0` always wins.
const storedStackPrototype = localStorage.getItem("__PROTOTYPE_stackNavigator");

const isStackPrototype =
  storedStackPrototype !== "0" &&
  (storedStackPrototype === "1" ||
    Capacitor.isNativePlatform() ||
    import.meta.env.VITE_STACK_PROTOTYPE === "true");

/**
 * The router whose screen owns the window scroll. Replaced once the stack
 * coordinator exists; undefined means a lone router, which always owns it.
 */
let getWindowScrollOwner: () => AnyRouter | undefined = () => undefined;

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
      created._scroll.n = false;
    }
  });

  if (isStackPrototype) {
    // The router scrolls the window to the top after every render it resolves.
    // Only the topmost screen owns the window: a screen below it, or a modal
    // entry over it, must never do it.
    //
    // A router also re-renders its unchanged location after it pushes: the
    // push opened a new stack entry, so its own location never moved. That is
    // not a navigation of this screen and must not reset its scroll either,
    // which matters when the new entry is a modal over it.
    let resetNextScroll = created._scroll.n;
    let lastScrolledKey: string | undefined;

    Object.defineProperty(created._scroll, "n", {
      // The router reads this once per rendered navigation.
      get: () => {
        const key = created.latestLocation.state.__TSR_key;
        const moved = key !== lastScrolledKey;
        lastScrolledKey = key;

        const owner = getWindowScrollOwner();

        return resetNextScroll && moved && (owner === undefined || owner === created);
      },
      set: (value: boolean) => {
        resetNextScroll = value;
      },
    });
  } else {
    created.subscribe("onResolved", () => trackPage(created.state.location.pathname));
  }

  return created;
}

const stackCoordinator = isStackPrototype
  ? createStackCoordinator({
      realHistory: history,
      createEntryRouter: createAppRouter,
      prewarm: async (entryRouter) => {
        await entryRouter.load();
      },
      // An overlay kept in the URL of the same screen (calculator, gallery, scanner)
      // pushes a history entry without leaving the screen.
      isSameScreen: (from, to) => from.pathname === to.pathname,
      describe: (entryRouter, pathname) => {
        const staticData = entryRouter.getMatchedRoutes(pathname)[2]?.options.staticData;

        return {
          // Decided when the entry is made: a function lets a route be a dialog in one state and a page in another.
          presentation: staticData?.presentation?.() ?? "screen",
          background: staticData?.background,
        };
      },
    })
  : undefined;

// A modal entry is on top, but the window still belongs to the screen under it.
if (stackCoordinator) getWindowScrollOwner = () => stackCoordinator.getSnapshot().base.router;

const singleRouter = stackCoordinator ? undefined : createAppRouter(history);

/** The router of the screen the user is looking at. */
function getActiveRouter() {
  const active = stackCoordinator?.getSnapshot().top.router ?? singleRouter;

  if (!active) throw new Error("No router has been created");

  return active;
}

function whenScreenReady(entryRouter: RegisteredRouter) {
  if (entryRouter.state.status === "idle" && entryRouter.state.resolvedLocation) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const unsubscribe = entryRouter.subscribe("onRendered", () => {
      unsubscribe();
      resolve();
    });
  });
}

/** The prototype's debug panel exists only on the dev server, never in a build. */
const stackDebugPanel = !import.meta.env.DEV
  ? "off"
  : Capacitor.isNativePlatform()
    ? "collapsed"
    : "open";

/** Back with nothing on screen to animate: the same rules the native back button had. */
function backWithoutTarget() {
  const { pathname, state } = getActiveRouter().state.location;
  const canGoBack = state.__TSR_index > 0;

  if (canGoBack) history.go(-1);
  else if (shouldNavigateToPartyListOnNativeBack({ canGoBack, pathname })) {
    void getActiveRouter().navigate({ to: "/", replace: true });
  }
}

/** Android only: the system back gesture drives the app's back gesture. */
const connectNativeGesture =
  stackCoordinator && Capacitor.getPlatform() === "android"
    ? (backGesture: BackGesture) =>
        connectAndroidBackGesture({
          backGesture,
          // When Back would leave the app, the system takes it and previews the home screen.
          canHandleBack: () => {
            const { top, below } = stackCoordinator.getSnapshot();

            return (
              sheetNavigation.hasOpenSheets() ||
              top.currentIndex > 0 ||
              below !== undefined ||
              shouldNavigateToPartyListOnNativeBack({
                canGoBack: false,
                pathname: top.location.pathname,
              })
            );
          },
          onChange: (listener) => {
            const unsubscribeStack = stackCoordinator.subscribe(listener);
            const unsubscribeSheets = sheetNavigation.onSheetsChange(listener);

            return () => {
              unsubscribeStack();
              unsubscribeSheets();
            };
          },
        })
    : undefined;

initializeAnalytics(Object.values(getActiveRouter().routesById).map((route) => route.fullPath));

let UpdateControllerComponent = UpdateController;

if (Capacitor.isNativePlatform()) {
  UpdateControllerComponent = UpdateControllerNative;
  const handledNativeOpenUrls = new Set<string>();

  function handleNativeOpenUrl(rawUrl: string) {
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

  void App.addListener("backButton", ({ canGoBack }) => {
    if (sheetNavigation.handleBack()) return;

    if (canGoBack) {
      history.go(-1);
    } else if (
      shouldNavigateToPartyListOnNativeBack({
        canGoBack,
        pathname: getActiveRouter().state.location.pathname,
      })
    ) {
      void getActiveRouter().navigate({ to: "/", replace: true });
    } else {
      void App.exitApp();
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
        <UpdateControllerComponent>
          <RepoContext value={repo}>
            <MediaGalleryController>
              <PremiumProvider>
                {stackCoordinator ? (
                  <InnerWrap>
                    <StackAppShell coordinator={stackCoordinator}>
                      <StackHost
                        coordinator={stackCoordinator}
                        whenScreenReady={whenScreenReady}
                        beginSheetGesture={sheetNavigation.beginBackGesture}
                        backWithoutTarget={backWithoutTarget}
                        edgeSwipe={Capacitor.getPlatform() !== "android"}
                        connectNativeGesture={connectNativeGesture}
                        transitionStyle={Capacitor.getPlatform() === "android" ? "android" : "ios"}
                        debugPanel={stackDebugPanel}
                        renderScreen={(entry) => <RouterProvider router={entry.router} />}
                      />
                    </StackAppShell>
                  </InnerWrap>
                ) : (
                  <RouterProvider router={getActiveRouter()} InnerWrap={InnerWrap} />
                )}
              </PremiumProvider>
              <Toaster />
            </MediaGalleryController>
          </RepoContext>
        </UpdateControllerComponent>
      </PwaUIProvider>
    </I18nProvider>,
  );
}

function InnerWrap({ children }: { children: React.ReactNode }) {
  // Initialize the party list to set the locale and other
  // settings on bootstrap.
  const { partyListHandle } = usePartyList();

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
