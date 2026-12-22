import { describe, expect, test, vi } from "vite-plus/test";
import {
  type AppUpdateInfo,
  AppUpdateAvailability,
  type AppUpdateResult,
  AppUpdateResultCode,
  type AppUpdatePlugin,
} from "@capawesome/capacitor-app-update";
import {
  getNativeAppUpdateState,
  performNativeAppUpdate,
  resumeNativeAppUpdate,
} from "./nativeAppUpdate.ts";

describe("native app updates", () => {
  test("does not call Play update APIs when Android has no Google Play support", async () => {
    const getAppUpdateInfo = createGetAppUpdateInfoMock();
    const appUpdate = createAppUpdate({ getAppUpdateInfo });
    const getAndroidAppUpdateInfo = createGetAndroidAppUpdateInfoMock();

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      getAndroidAppUpdateInfo,
      support: createUnsupportedAndroidUpdateSupport(),
    });

    await expect(
      getNativeAppUpdateState({
        appUpdate,
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ updateAction: null, checkFailed: true });

    expect(getAppUpdateInfo).not.toHaveBeenCalled();
    expect(getAndroidAppUpdateInfo).not.toHaveBeenCalled();
  });

  test("reports failed store checks without offering an update", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      getAndroidAppUpdateInfo: vi.fn<() => Promise<AppUpdateInfo>>(() =>
        Promise.reject(new Error("Google Play unavailable")),
      ),
    });

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ updateAction: null, checkFailed: true });
  });

  test("detects available native updates when Play update APIs succeed", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: true,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
    });

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ updateAction: "install" });
  });

  test("detects in-progress Android immediate updates", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: false,
        updateAvailability: AppUpdateAvailability.UPDATE_IN_PROGRESS,
      }),
    });

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ updateAction: "install" });
  });

  test("reports Play updates that do not allow the immediate flow", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: false,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
    });

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ updateAction: "install" });
  });

  test("does not report an update when Play has none, even if a newer release exists", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment();

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
        appVersion: "1.15.0",
        latestVersion: "1.18.0",
      }),
    ).resolves.toStrictEqual({ updateAction: null });
  });

  test.each([
    ["1.15.0", "1.18.0", "install"],
    ["1.18.0", "1.18.0", null],
    ["1.19.0", "1.18.0", null],
    ["1.15.0", null, null],
  ] as const)(
    "uses the released version when Play installed the app but can't be asked: %s vs %s",
    async (appVersion, latestVersion, updateAction) => {
      const getAndroidAppUpdateInfo = createGetAndroidAppUpdateInfoMock();

      const nativeUpdateEnvironment = createNativeUpdateEnvironment({
        getAndroidAppUpdateInfo,
        support: createPlayInstallWithoutServicesSupport(),
      });

      await expect(
        getNativeAppUpdateState({
          appUpdate: createAppUpdate(),
          nativeUpdateEnvironment,
          platform: "android",
          appVersion,
          latestVersion,
        }),
      ).resolves.toStrictEqual(
        latestVersion === null ? { updateAction, checkFailed: true } : { updateAction },
      );
      expect(getAndroidAppUpdateInfo).not.toHaveBeenCalled();
    },
  );

  test.each([
    ["1.15.0", "1.18.0", true, "download"],
    ["1.15.0", "1.18.0", null, null],
    ["1.15.0", "1.18.0", false, null],
    ["1.18.0", "1.18.0", true, null],
    ["1.15.0", null, true, null],
  ] as const)(
    "offers installs outside Google Play a newer release only with an APK: %s vs %s, APK %s",
    async (appVersion, latestVersion, hasApk, updateAction) => {
      const getAndroidAppUpdateInfo = createGetAndroidAppUpdateInfoMock();
      const hasReleaseApk = vi.fn<(version: string) => Promise<boolean | null>>(async () => hasApk);

      const nativeUpdateEnvironment = createNativeUpdateEnvironment({
        getAndroidAppUpdateInfo,
        support: createUnsupportedAndroidUpdateSupport(),
      });

      await expect(
        getNativeAppUpdateState({
          appUpdate: createAppUpdate(),
          nativeUpdateEnvironment,
          platform: "android",
          appVersion,
          latestVersion,
          hasReleaseApk,
        }),
      ).resolves.toStrictEqual(
        latestVersion === null || hasApk === null
          ? { updateAction, checkFailed: true }
          : { updateAction },
      );
      expect(getAndroidAppUpdateInfo).not.toHaveBeenCalled();
      // The GitHub API is only asked when a newer version exists.
      expect(hasReleaseApk.mock.calls).toEqual(
        latestVersion !== null && appVersion !== latestVersion ? [[latestVersion]] : [],
      );
    },
  );

  test("fails open when the Android installer can't be determined", async () => {
    const nativeUpdateEnvironment = {
      ...createNativeUpdateEnvironment(),
      getAndroidUpdateSupport: vi.fn<() => Promise<never>>(() =>
        Promise.reject(new Error("Plugin unavailable")),
      ),
    };

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
        appVersion: "1.15.0",
        latestVersion: "1.18.0",
      }),
    ).resolves.toStrictEqual({ updateAction: null, checkFailed: true });
  });

  test("does not start Android updates when Google Play support is missing", async () => {
    const performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock();

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      performAndroidImmediateUpdate,
      support: createUnsupportedAndroidUpdateSupport(),
    });

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ status: "unavailable" });

    expect(performAndroidImmediateUpdate).not.toHaveBeenCalled();
  });

  test("opens the Play listing when Play does not allow the immediate flow", async () => {
    const performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock();
    const openExternal = vi.fn<(href: string) => void>();

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: false,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
      performAndroidImmediateUpdate,
    });

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
        openExternal,
      }),
    ).resolves.toStrictEqual({ status: "started" });

    expect(performAndroidImmediateUpdate).not.toHaveBeenCalled();
    expect(openExternal).toHaveBeenCalledWith(
      "https://play.google.com/store/apps/details?id=app.trizum.capacitor",
    );
  });

  test("opens the Play listing for a newer release when Play can't be asked", async () => {
    const openExternal = vi.fn<(href: string) => void>();

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment: createNativeUpdateEnvironment({
          support: createPlayInstallWithoutServicesSupport(),
        }),
        platform: "android",
        appVersion: "1.15.0",
        latestVersion: "1.18.0",
        openExternal,
      }),
    ).resolves.toStrictEqual({ status: "started" });

    expect(openExternal).toHaveBeenCalledWith(
      "https://play.google.com/store/apps/details?id=app.trizum.capacitor",
    );
  });

  test("opens the mobile GitHub release for installs outside Google Play", async () => {
    const openExternal = vi.fn<(href: string) => void>();
    const performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock();

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment: createNativeUpdateEnvironment({
          performAndroidImmediateUpdate,
          support: createUnsupportedAndroidUpdateSupport(),
        }),
        platform: "android",
        appVersion: "1.15.0",
        latestVersion: "1.18.0",
        hasReleaseApk: async () => true,
        openExternal,
      }),
    ).resolves.toStrictEqual({ status: "started" });

    expect(openExternal).toHaveBeenCalledWith(
      "https://github.com/HorusGoul/trizum/releases/tag/%40trizum%2Fmobile%401.18.0",
    );
    expect(performAndroidImmediateUpdate).not.toHaveBeenCalled();
  });

  test("starts Android immediate updates when they are allowed", async () => {
    const performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock();

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: true,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
      performAndroidImmediateUpdate,
    });

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ status: "started" });

    expect(performAndroidImmediateUpdate).toHaveBeenCalledTimes(1);
  });

  test("shares one Android immediate update start across concurrent requests", async () => {
    const immediateUpdateResult = createDeferred<AppUpdateResult>();

    const performAndroidImmediateUpdate = vi.fn<() => Promise<AppUpdateResult>>(
      () => immediateUpdateResult.promise,
    );

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: true,
        updateAvailability: AppUpdateAvailability.UPDATE_IN_PROGRESS,
      }),
      performAndroidImmediateUpdate,
    });

    const manualUpdate = performNativeAppUpdate({
      appUpdate: createAppUpdate(),
      nativeUpdateEnvironment,
      platform: "android",
    });

    const resumedUpdate = resumeNativeAppUpdate({
      nativeUpdateEnvironment,
      platform: "android",
    });

    await waitUntil(() => expect(performAndroidImmediateUpdate).toHaveBeenCalledTimes(1));
    immediateUpdateResult.resolve({ code: AppUpdateResultCode.OK });

    await expect(Promise.all([manualUpdate, resumedUpdate])).resolves.toStrictEqual([
      { status: "started" },
      { status: "started" },
    ]);
    expect(performAndroidImmediateUpdate).toHaveBeenCalledTimes(1);
  });

  test("maps non-OK Android immediate update results", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: true,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
      performAndroidImmediateUpdate: createPerformAndroidImmediateUpdateMock(
        AppUpdateResultCode.NOT_ALLOWED,
      ),
    });

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ status: "not-allowed" });
  });

  test("returns failed when Android immediate updates reject", async () => {
    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: true,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
      performAndroidImmediateUpdate: vi.fn<() => Promise<AppUpdateResult>>(() =>
        Promise.reject(new Error("Update failed")),
      ),
    });

    await expect(
      performNativeAppUpdate({
        appUpdate: createAppUpdate(),
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ status: "failed" });
  });

  test("resumes in-progress Android immediate updates", async () => {
    const performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock();

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: false,
        updateAvailability: AppUpdateAvailability.UPDATE_IN_PROGRESS,
      }),
      performAndroidImmediateUpdate,
    });

    await expect(
      resumeNativeAppUpdate({
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ status: "started" });

    expect(performAndroidImmediateUpdate).toHaveBeenCalledTimes(1);
  });

  test("does not resume newly available Android immediate updates", async () => {
    const performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock();

    const nativeUpdateEnvironment = createNativeUpdateEnvironment({
      appUpdateInfo: createAppUpdateInfo({
        immediateUpdateAllowed: true,
        updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
      }),
      performAndroidImmediateUpdate,
    });

    await expect(
      resumeNativeAppUpdate({
        nativeUpdateEnvironment,
        platform: "android",
      }),
    ).resolves.toStrictEqual({ status: "unavailable" });

    expect(performAndroidImmediateUpdate).not.toHaveBeenCalled();
  });

  test.each([
    ["16_7", "17.0", "update-os"],
    ["17_4", "17.0", "install"],
    // Unknown device or minimum versions keep offering the App Store.
    ["18_6", "26.0", "install"],
    ["16_7", undefined, "install"],
  ] as const)(
    "checks the iOS version the update needs: device %s, minimum %s",
    async (deviceVersion, minimumOsVersion, updateAction) => {
      const getAppUpdateInfo = vi.fn<AppUpdatePlugin["getAppUpdateInfo"]>(() =>
        Promise.resolve(
          createAppUpdateInfo({
            updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE,
            minimumOsVersion,
          }),
        ),
      );

      await expect(
        getNativeAppUpdateState({
          appUpdate: createAppUpdate({ getAppUpdateInfo }),
          nativeUpdateEnvironment: createNativeUpdateEnvironment(),
          platform: "ios",
          userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS ${deviceVersion} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`,
        }),
      ).resolves.toStrictEqual({ updateAction });
    },
  );

  test("reports App Store updates on iOS", async () => {
    const getAppUpdateInfo = vi.fn<AppUpdatePlugin["getAppUpdateInfo"]>(() =>
      Promise.resolve(
        createAppUpdateInfo({ updateAvailability: AppUpdateAvailability.UPDATE_AVAILABLE }),
      ),
    );

    await expect(
      getNativeAppUpdateState({
        appUpdate: createAppUpdate({ getAppUpdateInfo }),
        nativeUpdateEnvironment: createNativeUpdateEnvironment(),
        platform: "ios",
      }),
    ).resolves.toStrictEqual({ updateAction: "install" });
  });

  test("opens the App Store for iOS updates", async () => {
    const openAppStore = vi.fn<AppUpdatePlugin["openAppStore"]>(() => Promise.resolve());
    const appUpdate = createAppUpdate({ openAppStore });

    await expect(
      performNativeAppUpdate({
        appUpdate,
        nativeUpdateEnvironment: createNativeUpdateEnvironment(),
        platform: "ios",
      }),
    ).resolves.toStrictEqual({ status: "started" });

    expect(openAppStore).toHaveBeenCalledWith({ appId: "6755971747" });
  });
});

function createSupportedAndroidUpdateSupport() {
  return {
    hasAvailableGooglePlayServices: true,
    hasGooglePlayServices: true,
    hasGooglePlayStore: true,
    supportsGooglePlayInAppUpdates: true,
    wasInstalledByGooglePlayStore: true,
  };
}

function createPlayInstallWithoutServicesSupport() {
  return {
    hasAvailableGooglePlayServices: false,
    hasGooglePlayServices: false,
    hasGooglePlayStore: true,
    supportsGooglePlayInAppUpdates: false,
    wasInstalledByGooglePlayStore: true,
  };
}

function createUnsupportedAndroidUpdateSupport() {
  return {
    hasAvailableGooglePlayServices: false,
    hasGooglePlayServices: false,
    hasGooglePlayStore: false,
    supportsGooglePlayInAppUpdates: false,
    wasInstalledByGooglePlayStore: false,
  };
}

function createNativeUpdateEnvironment({
  appUpdateInfo = createAppUpdateInfo(),
  getAndroidAppUpdateInfo = createGetAndroidAppUpdateInfoMock(appUpdateInfo),
  performAndroidImmediateUpdate = createPerformAndroidImmediateUpdateMock(),
  support = createSupportedAndroidUpdateSupport(),
}: {
  appUpdateInfo?: AppUpdateInfo;
  getAndroidAppUpdateInfo?: () => Promise<AppUpdateInfo>;
  performAndroidImmediateUpdate?: () => Promise<AppUpdateResult>;
  support?: {
    hasAvailableGooglePlayServices: boolean;
    hasGooglePlayServices: boolean;
    hasGooglePlayStore: boolean;
    supportsGooglePlayInAppUpdates: boolean;
    wasInstalledByGooglePlayStore: boolean;
  };
} = {}) {
  return {
    getAndroidAppUpdateInfo,
    getAndroidUpdateSupport: vi.fn<() => Promise<typeof support>>(() => Promise.resolve(support)),
    performAndroidImmediateUpdate,
  };
}

function createAppUpdateInfo(overrides: Partial<AppUpdateInfo> = {}): AppUpdateInfo {
  return {
    currentVersionCode: "1",
    currentVersionName: "1.0.0",
    immediateUpdateAllowed: false,
    updateAvailability: AppUpdateAvailability.UPDATE_NOT_AVAILABLE,
    ...overrides,
  };
}

function createGetAndroidAppUpdateInfoMock(appUpdateInfo: AppUpdateInfo = createAppUpdateInfo()) {
  return vi.fn<() => Promise<AppUpdateInfo>>(() => Promise.resolve(appUpdateInfo));
}

function createPerformAndroidImmediateUpdateMock(code = AppUpdateResultCode.OK) {
  return vi.fn<() => Promise<AppUpdateResult>>(() => Promise.resolve({ code }));
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });

  return { promise, resolve };
}

async function waitUntil(assertion: () => void) {
  let error: unknown;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      assertion();

      return;
    } catch (nextError) {
      error = nextError;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  throw error;
}

function createAppUpdate(overrides: Partial<AppUpdatePlugin> = {}): AppUpdatePlugin {
  return {
    addListener: vi.fn<AppUpdatePlugin["addListener"]>(() =>
      Promise.resolve({ remove: () => Promise.resolve() }),
    ),
    completeFlexibleUpdate: vi.fn<AppUpdatePlugin["completeFlexibleUpdate"]>(() =>
      Promise.resolve(),
    ),
    getAppUpdateInfo: createGetAppUpdateInfoMock(),
    openAppStore: vi.fn<AppUpdatePlugin["openAppStore"]>(() => Promise.resolve()),
    performImmediateUpdate: vi.fn<AppUpdatePlugin["performImmediateUpdate"]>(() =>
      Promise.resolve({ code: AppUpdateResultCode.OK }),
    ),
    removeAllListeners: vi.fn<AppUpdatePlugin["removeAllListeners"]>(() => Promise.resolve()),
    startFlexibleUpdate: vi.fn<AppUpdatePlugin["startFlexibleUpdate"]>(() =>
      Promise.resolve({ code: AppUpdateResultCode.OK }),
    ),
    ...overrides,
  };
}

function createGetAppUpdateInfoMock() {
  return vi.fn<AppUpdatePlugin["getAppUpdateInfo"]>(() =>
    Promise.resolve({
      currentVersionCode: "1",
      currentVersionName: "1.0.0",
      immediateUpdateAllowed: false,
      updateAvailability: AppUpdateAvailability.UPDATE_NOT_AVAILABLE,
    }),
  );
}
