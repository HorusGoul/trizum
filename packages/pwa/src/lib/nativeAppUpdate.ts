import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  AppUpdate,
  AppUpdateAvailability,
  AppUpdateResultCode,
  type AppUpdateInfo,
  type AppUpdateResult,
  type AppUpdatePlugin,
} from "@capawesome/capacitor-app-update";
import { getLogger } from "#src/lib/log.ts";
import { APPLE_APP_ID, getAppStoreUrl } from "#src/lib/appStores.ts";
import { isOlderAppVersion } from "#src/lib/appVersion.ts";
import { openExternalHref, type ExternalHref } from "#src/lib/externalHref.ts";
import { isBelowMinimumIosVersion } from "#src/lib/iosVersion.ts";
import {
  getMobileReleaseUrl,
  hasMobileReleaseApk,
  type HasMobileReleaseApk,
} from "#src/lib/mobileRelease.ts";
import type { UpdateAction } from "#src/components/UpdateContext.tsx";

const logger = getLogger("lib", "nativeAppUpdate");

export interface NativeAppUpdateState {
  checkFailed?: true;
  updateAction: UpdateAction | null;
}

export interface NativeAppUpdateResult {
  status: "canceled" | "failed" | "not-allowed" | "started" | "unavailable";
}

interface AndroidUpdateSupport {
  hasAvailableGooglePlayServices: boolean;
  hasGooglePlayServices: boolean;
  hasGooglePlayStore: boolean;
  supportsGooglePlayInAppUpdates: boolean;
  wasInstalledByGooglePlayStore: boolean;
}

interface NativeUpdateEnvironmentPlugin {
  getAndroidAppUpdateInfo: () => Promise<AppUpdateInfo>;
  getAndroidUpdateSupport: () => Promise<AndroidUpdateSupport>;
  performAndroidImmediateUpdate: () => Promise<AppUpdateResult>;
}

const NativeUpdateEnvironment =
  registerPlugin<NativeUpdateEnvironmentPlugin>("NativeUpdateEnvironment");

let pendingAndroidImmediateUpdate: Promise<NativeAppUpdateResult> | null = null;

/** Where an update for this install comes from, if one is available. */
type NativeUpdateRoute =
  | { kind: "none" }
  | { kind: "failed" }
  | { kind: "app-store" }
  | { kind: "ios-too-old" }
  | { kind: "play-immediate" }
  | { kind: "play-listing"; href: ExternalHref }
  | { kind: "github-release"; href: ExternalHref };

interface NativeAppUpdateOptions {
  platform?: string;
  appUpdate?: AppUpdatePlugin;
  nativeUpdateEnvironment?: NativeUpdateEnvironmentPlugin;
  /** The running app's version. */
  appVersion?: string;
  /** The newest released version, from the flags response, when known. */
  latestVersion?: string | null;
  /** Read for the iOS version; see `isBelowMinimumIosVersion`. */
  userAgent?: string;
  hasReleaseApk?: HasMobileReleaseApk;
}

export async function getNativeAppUpdateState(
  options: NativeAppUpdateOptions = {},
): Promise<NativeAppUpdateState> {
  const route = await getNativeUpdateRoute(options);

  return route.kind === "failed"
    ? { updateAction: null, checkFailed: true }
    : { updateAction: getUpdateAction(route) };
}

function getUpdateAction(route: NativeUpdateRoute): UpdateAction | null {
  switch (route.kind) {
    case "failed":
    case "none":
      return null;
    case "ios-too-old":
      return "update-os";
    case "github-release":
      return "download";
    case "app-store":
    case "play-immediate":
    case "play-listing":
      return "install";
  }
}

export async function performNativeAppUpdate({
  openExternal = openExternalHref,
  ...options
}: NativeAppUpdateOptions & {
  openExternal?: (href: ExternalHref) => void;
} = {}): Promise<NativeAppUpdateResult> {
  const { appUpdate = AppUpdate, nativeUpdateEnvironment = NativeUpdateEnvironment } = options;

  try {
    if ((options.platform ?? Capacitor.getPlatform()) === "ios") {
      await appUpdate.openAppStore({
        appId: APPLE_APP_ID,
      });

      return { status: "started" };
    }

    const route = await getNativeUpdateRoute(options);

    if (route.kind === "play-listing" || route.kind === "github-release") {
      openExternal(route.href);

      return { status: "started" };
    }

    if (route.kind === "play-immediate") {
      return await performAndroidImmediateUpdate(nativeUpdateEnvironment);
    }

    if (route.kind === "none" || route.kind === "failed") {
      return { status: "unavailable" };
    }
  } catch (error) {
    logger.warning("Native app update failed", { error });
  }

  return { status: "failed" };
}

export async function resumeNativeAppUpdate({
  platform = Capacitor.getPlatform(),
  nativeUpdateEnvironment = NativeUpdateEnvironment,
}: {
  platform?: string;
  nativeUpdateEnvironment?: NativeUpdateEnvironmentPlugin;
} = {}): Promise<NativeAppUpdateResult> {
  if (platform !== "android") {
    return { status: "unavailable" };
  }

  try {
    const androidUpdateSupport = await getAndroidUpdateSupport(nativeUpdateEnvironment);

    if (!androidUpdateSupport?.supportsGooglePlayInAppUpdates) {
      return { status: "unavailable" };
    }

    const result = await nativeUpdateEnvironment.getAndroidAppUpdateInfo();

    if (result.updateAvailability !== AppUpdateAvailability.UPDATE_IN_PROGRESS) {
      return { status: "unavailable" };
    }

    return await performAndroidImmediateUpdate(nativeUpdateEnvironment);
  } catch (error) {
    logger.warning("Native app update resume failed", { error });

    return { status: "failed" };
  }
}

/**
 * Decides how this install can update. A failed check never blocks launch.
 */
async function getNativeUpdateRoute({
  platform = Capacitor.getPlatform(),
  appUpdate = AppUpdate,
  nativeUpdateEnvironment = NativeUpdateEnvironment,
  appVersion = import.meta.env.VITE_APP_VERSION,
  latestVersion = null,
  userAgent = navigator.userAgent,
  hasReleaseApk = hasMobileReleaseApk,
}: NativeAppUpdateOptions): Promise<NativeUpdateRoute> {
  if (platform === "android") {
    const support = await getAndroidUpdateSupport(nativeUpdateEnvironment);

    if (!support) {
      return { kind: "failed" };
    }

    if (!support.supportsGooglePlayInAppUpdates && !latestVersion) return { kind: "failed" };

    const hasNewerRelease = isOlderAppVersion(appVersion, latestVersion);

    // Direct APKs, Obtainium, Aurora and other installers: only offer a
    // version whose GitHub release already carries an APK.
    if (!support.wasInstalledByGooglePlayStore) {
      if (!hasNewerRelease || latestVersion === null) return { kind: "none" };

      const hasApk = await hasReleaseApk(latestVersion);

      if (hasApk === null) return { kind: "failed" };

      return hasApk
        ? { kind: "github-release", href: getMobileReleaseUrl(latestVersion) }
        : { kind: "none" };
    }

    // Installed by Play, but Play can't be asked: trust the released version.
    if (!support.supportsGooglePlayInAppUpdates) {
      return hasNewerRelease
        ? { kind: "play-listing", href: getAppStoreUrl("android") }
        : { kind: "none" };
    }

    try {
      const result = await nativeUpdateEnvironment.getAndroidAppUpdateInfo();

      return getGooglePlayUpdateRoute(result);
    } catch (error) {
      logger.warning("Native Android app update check failed", { error });

      return { kind: "failed" };
    }
  }

  try {
    const result = await appUpdate.getAppUpdateInfo();

    if (result.updateAvailability === AppUpdateAvailability.UNKNOWN) return { kind: "failed" };

    if (result.updateAvailability !== AppUpdateAvailability.UPDATE_AVAILABLE) {
      return { kind: "none" };
    }

    // The App Store can't install a version this iOS is too old for. When the
    // device version is unknown, offer the store as before.
    return isBelowMinimumIosVersion(result.minimumOsVersion, userAgent) === true
      ? { kind: "ios-too-old" }
      : { kind: "app-store" };
  } catch (error) {
    logger.warning("Native app update check failed", { error });

    return { kind: "failed" };
  }
}

function getGooglePlayUpdateRoute(result: AppUpdateInfo): NativeUpdateRoute {
  if (result.updateAvailability === AppUpdateAvailability.UNKNOWN) return { kind: "failed" };

  if (result.updateAvailability === AppUpdateAvailability.UPDATE_IN_PROGRESS) {
    return { kind: "play-immediate" };
  }

  if (result.updateAvailability !== AppUpdateAvailability.UPDATE_AVAILABLE) {
    return { kind: "none" };
  }

  // Play has the update but won't run the in-app flow: send the user to the listing.
  return result.immediateUpdateAllowed === true
    ? { kind: "play-immediate" }
    : { kind: "play-listing", href: getAppStoreUrl("android") };
}

/** `null` when the installer can't be determined, so no update route is guessed. */
async function getAndroidUpdateSupport(
  nativeUpdateEnvironment: NativeUpdateEnvironmentPlugin,
): Promise<AndroidUpdateSupport | null> {
  try {
    return await nativeUpdateEnvironment.getAndroidUpdateSupport();
  } catch (error) {
    logger.warning("Android update support check failed", { error });

    return null;
  }
}

function performAndroidImmediateUpdate(
  nativeUpdateEnvironment: NativeUpdateEnvironmentPlugin,
): Promise<NativeAppUpdateResult> {
  if (pendingAndroidImmediateUpdate != null) {
    return pendingAndroidImmediateUpdate;
  }

  pendingAndroidImmediateUpdate = nativeUpdateEnvironment
    .performAndroidImmediateUpdate()
    .then(mapAppUpdateResult)
    .catch((cause: unknown) => {
      logger.warning("Native Android immediate update failed", { error: cause });

      return { status: "failed" } satisfies NativeAppUpdateResult;
    })
    .finally(() => {
      pendingAndroidImmediateUpdate = null;
    });

  return pendingAndroidImmediateUpdate;
}

function mapAppUpdateResult(result: AppUpdateResult): NativeAppUpdateResult {
  if (result.code === AppUpdateResultCode.OK) {
    return { status: "started" };
  }

  if (result.code === AppUpdateResultCode.CANCELED) {
    return { status: "canceled" };
  }

  if (result.code === AppUpdateResultCode.NOT_AVAILABLE) {
    return { status: "unavailable" };
  }

  if (result.code === AppUpdateResultCode.NOT_ALLOWED) {
    return { status: "not-allowed" };
  }

  logger.warning("Native app update did not start", { result });

  return { status: "failed" };
}
