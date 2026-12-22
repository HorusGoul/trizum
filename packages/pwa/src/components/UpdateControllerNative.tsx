import {
  canStartUpdate,
  UpdateContext,
  type UpdateAction,
  type UpdateCheckResult,
} from "./UpdateContext";
import {
  getNativeAppUpdateState,
  performNativeAppUpdate,
  resumeNativeAppUpdate,
} from "#src/lib/nativeAppUpdate.ts";
import { listenForAppState, type ListenForAppState } from "#src/lib/nativeAppLifecycle.ts";
import { RefreshFeatureFlagsContext } from "#src/lib/featureFlags/featureFlagsState.ts";
import { loadUpdatePolicy, type UpdatePolicy } from "#src/lib/updatePolicy.ts";
import { isUpdateRequired } from "#src/lib/appVersion.ts";
import { useForcedUpdateSession } from "#src/lib/forcedUpdateSession.ts";
import { use, useEffect, useEffectEvent, useRef, useState } from "react";

const nativeUpdates = { getNativeAppUpdateState, performNativeAppUpdate, resumeNativeAppUpdate };

type NativeUpdates = typeof nativeUpdates;

interface NativeUpdateSnapshot {
  policy: UpdatePolicy | null;
  updateAction: UpdateAction | null;
  /** A fresh flag check and the store check that follows it have both settled. */
  isLaunchCheckSettled: boolean;
}

export function UpdateControllerNative({
  children,
  updates = nativeUpdates,
  subscribeToAppState = listenForAppState,
  appVersion = import.meta.env.VITE_APP_VERSION,
  launchCheckWindowMs,
}: {
  children: React.ReactNode;
  updates?: NativeUpdates;
  subscribeToAppState?: ListenForAppState;
  appVersion?: string;
  launchCheckWindowMs?: number;
}) {
  const refreshFlags = use(RefreshFeatureFlagsContext);

  const [snapshot, setSnapshot] = useState<NativeUpdateSnapshot>({
    policy: null,
    updateAction: null,
    isLaunchCheckSettled: false,
  });

  const [isUpdating, setIsUpdating] = useState(false);
  const refreshRequestRef = useRef<Promise<UpdatePolicy | null> | null>(null);

  // The latest request wins, so a slow launch check can't undo a newer verdict.
  async function refresh(): Promise<UpdateCheckResult> {
    const request = loadUpdatePolicy(refreshFlags);
    refreshRequestRef.current = request;

    const policy = await request;

    if (request !== refreshRequestRef.current) return "failed";

    // Apply the policy before the store answers: a cleared or unreachable
    // limit releases the screen even if the store check is slow or hangs.
    setSnapshot((current) => ({ ...current, policy }));

    const { updateAction, checkFailed } = await updates.getNativeAppUpdateState({
      appVersion,
      latestVersion: policy?.latestVersion ?? null,
    });

    if (request !== refreshRequestRef.current) return "failed";
    setSnapshot({ policy, updateAction, isLaunchCheckSettled: policy !== null });

    if (checkFailed) return "failed";

    return updateAction ? "available" : "current";
  }

  async function resume() {
    const result = await updates.resumeNativeAppUpdate();

    if (result.status === "started") {
      await refresh();
    }
  }

  const refreshUpdates = useEffectEvent(refresh);
  const resumeUpdate = useEffectEvent(resume);

  useEffect(() => {
    void refreshUpdates();

    return () => {
      refreshRequestRef.current = null;
    };
  }, [refreshFlags]);

  function update() {
    setIsUpdating(true);

    return updates
      .performNativeAppUpdate({
        appVersion,
        latestVersion: snapshot.policy?.latestVersion ?? null,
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
    void resumeUpdate();

    const listener = subscribeToAppState(({ isActive }) => {
      if (isActive) {
        void refreshUpdates();
        void resumeUpdate();
      }
    });

    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, [subscribeToAppState]);

  const isBlocked = useForcedUpdateSession({
    isUpdateRequiredNow: isUpdateRequired({
      appVersion,
      forceUpdateUpToVersion: snapshot.policy?.forceUpdateUpToVersion ?? null,
      hasUpdate: snapshot.updateAction !== null,
    }),
    isLaunchCheckSettled: snapshot.isLaunchCheckSettled,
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
        checkForUpdate: refresh,
      }}
    >
      {children}
    </UpdateContext>
  );
}
