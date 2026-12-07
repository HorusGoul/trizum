import { canStartUpdate, UpdateContext, type UpdateAction } from "./UpdateContext";
import {
  getNativeAppUpdateState,
  performNativeAppUpdate,
  resumeNativeAppUpdate,
} from "#src/lib/nativeAppUpdate.ts";
import { listenForAppState, type ListenForAppState } from "#src/lib/nativeAppLifecycle.ts";
import { loadAppConfig, type AppConfig, type LoadAppConfig } from "#src/lib/appConfig.ts";
import { isUpdateRequired } from "#src/lib/appVersion.ts";
import { useForcedUpdateSession } from "#src/lib/forcedUpdateSession.ts";
import { useEffect, useEffectEvent, useRef, useState } from "react";

const nativeUpdates = { getNativeAppUpdateState, performNativeAppUpdate, resumeNativeAppUpdate };

type NativeUpdates = typeof nativeUpdates;

interface NativeUpdateSnapshot {
  appConfig: AppConfig | null;
  updateAction: UpdateAction | null;
}

export function UpdateControllerNative({
  children,
  updates = nativeUpdates,
  subscribeToAppState = listenForAppState,
  loadConfig = loadAppConfig,
  appVersion = import.meta.env.VITE_APP_VERSION,
  launchCheckWindowMs,
}: {
  children: React.ReactNode;
  updates?: NativeUpdates;
  subscribeToAppState?: ListenForAppState;
  loadConfig?: LoadAppConfig;
  appVersion?: string;
  launchCheckWindowMs?: number;
}) {
  const [snapshot, setSnapshot] = useState<NativeUpdateSnapshot>({
    appConfig: null,
    updateAction: null,
  });

  // The launch check ends when one config fetch and the store check after it
  // have both settled.
  const [isLaunchCheckSettled, setIsLaunchCheckSettled] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const refreshRequestRef = useRef(0);

  // The latest request wins, so a slow launch check can't undo a newer verdict.
  async function refresh() {
    const request = ++refreshRequestRef.current;
    const appConfig = await loadConfig();

    if (request !== refreshRequestRef.current) return;

    // Apply the policy before the store answers: a cleared or unreachable
    // limit releases the screen even if the store check is slow or hangs.
    setSnapshot((current) => ({ ...current, appConfig }));

    const { updateAction } = await updates.getNativeAppUpdateState({
      appVersion,
      latestVersion: appConfig?.latestVersion ?? null,
    });

    if (request === refreshRequestRef.current) {
      setSnapshot({ appConfig, updateAction });
      setIsLaunchCheckSettled(true);
    }
  }

  async function resume() {
    const result = await updates.resumeNativeAppUpdate();

    if (result.status === "started") {
      await refresh();
    }
  }

  const onLaunchOrForeground = useEffectEvent(() => {
    void refresh();
    void resume();
  });

  function update() {
    setIsUpdating(true);

    return updates
      .performNativeAppUpdate({
        appVersion,
        latestVersion: snapshot.appConfig?.latestVersion ?? null,
      })
      .then((result) => {
        // Not awaited: a store check that hangs must not keep the button busy.
        void refresh();

        return result;
      })
      .finally(() => {
        setIsUpdating(false);
      });
  }

  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- Cleanup awaits and removes the promised Capacitor listener; follow-up: https://github.com/HorusGoul/trizum/issues/508
  useEffect(() => {
    onLaunchOrForeground();

    const listener = subscribeToAppState(({ isActive }) => {
      if (isActive) {
        onLaunchOrForeground();
      }
    });

    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, [subscribeToAppState]);

  const isBlocked = useForcedUpdateSession({
    isUpdateRequiredNow: isUpdateRequired({
      appVersion,
      forceUpdateUpToVersion: snapshot.appConfig?.forceUpdateUpToVersion ?? null,
      hasUpdate: snapshot.updateAction !== null,
    }),
    isLaunchCheckSettled,
    windowMs: launchCheckWindowMs,
  });

  return (
    <UpdateContext
      value={{
        isUpdateAvailable: canStartUpdate(snapshot.updateAction),
        updateAction: snapshot.updateAction,
        isUpdateRequired: isBlocked,
        isUpdating,
        update,
        checkForUpdate: () => void refresh(),
      }}
    >
      {children}
    </UpdateContext>
  );
}
