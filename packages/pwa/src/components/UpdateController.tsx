import {
  applyServiceWorkerUpdate,
  checkServiceWorkerUpdate,
  settleServiceWorkerUpdate,
} from "#src/lib/checkServiceWorkerUpdate.ts";
import { t } from "@lingui/core/macro";
import { useRegisterSW } from "virtual:pwa-register/react";
import { showUpdateResultFeedback } from "#src/lib/updateResultFeedback.ts";
import { loadAppConfig, type AppConfig, type LoadAppConfig } from "#src/lib/appConfig.ts";
import { isOlderAppVersion, isUpdateRequired } from "#src/lib/appVersion.ts";
import { useForcedUpdateSession } from "#src/lib/forcedUpdateSession.ts";
import { listenForWebForeground, type ListenForWebForeground } from "#src/lib/webForeground.ts";
import { type UpdateResult, UpdateContext } from "./UpdateContext";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";

const UPDATE_TOAST_ID = "update-toast";

export function UpdateController({
  children,
  loadConfig = loadAppConfig,
  subscribeToForeground = listenForWebForeground,
  appVersion = import.meta.env.VITE_APP_VERSION,
}: {
  children: React.ReactNode;
  loadConfig?: LoadAppConfig;
  subscribeToForeground?: ListenForWebForeground;
  appVersion?: string;
}) {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const didCheckForUpdateRef = useRef(false);
  const configRequestRef = useRef(0);
  const [isUpdating, setIsUpdating] = useState(false);
  const [appConfig, setAppConfig] = useState<AppConfig | null>(null);
  const [isLaunchConfigSettled, setIsLaunchConfigSettled] = useState(false);

  // Without service workers there is nothing to wait for at launch.
  const [isLaunchWorkerSettled, setIsLaunchWorkerSettled] = useState(
    () => !("serviceWorker" in navigator),
  );

  // Read straight from the registration at launch: the plugin reports a
  // waiting worker a moment later than the worker reaches that state.
  const [hasLaunchWaitingWorker, setHasLaunchWaitingWorker] = useState(false);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW: (_url, registration) => {
      registrationRef.current = registration ?? null;

      if (!registration) {
        setIsLaunchWorkerSettled(true);

        return;
      }

      void settleServiceWorkerUpdate(registration).then((hasWaitingWorker) => {
        setHasLaunchWaitingWorker(hasWaitingWorker);
        setIsLaunchWorkerSettled(true);
      });
    },
    onRegisterError() {
      setIsLaunchWorkerSettled(true);
    },
    onNeedRefresh() {
      // A waiting worker is always available to the forced-update screen; the
      // toast only answers a user-initiated check.
      if (!didCheckForUpdateRef.current) {
        return;
      }

      toast(t`Update available`, {
        action: {
          label: t`Reload`,
          onClick: () => void update().then(showUpdateResultFeedback),
        },
        id: UPDATE_TOAST_ID,
      });
    },
  });

  // The latest request wins, so a slow launch response can't undo a newer verdict.
  const refreshAppConfig = useEffectEvent(async () => {
    const request = ++configRequestRef.current;
    const config = await loadConfig();

    if (request === configRequestRef.current) {
      setAppConfig(config);
      setIsLaunchConfigSettled(true);
    }
  });

  useEffect(() => {
    void refreshAppConfig();

    return subscribeToForeground(() => {
      void checkServiceWorkerUpdate(registrationRef.current);
      void refreshAppConfig();
    });
  }, [subscribeToForeground]);

  async function update(): Promise<UpdateResult> {
    setIsUpdating(true);
    showUpdatingToast();

    try {
      await applyServiceWorkerUpdate({
        registration: registrationRef.current,
        activateWaitingWorker: () => updateServiceWorker(true),
      });

      return { status: "started" };
    } catch {
      toast.dismiss(UPDATE_TOAST_ID);
      // oxlint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- Failure resets here; success stays busy until the service-worker reload.
      setIsUpdating(false);

      return { status: "failed" };
    }
  }

  const isUpdateAvailable = needRefresh || hasLaunchWaitingWorker;

  const isBlocked = useForcedUpdateSession({
    isUpdateRequiredNow: isUpdateRequired({
      appVersion,
      forceUpdateUpToVersion: appConfig?.forceUpdateUpToVersion ?? null,
      // A waiting worker from a rollback or a same-version redeploy is not a newer version.
      hasUpdate:
        isUpdateAvailable && isOlderAppVersion(appVersion, appConfig?.latestVersion ?? null),
    }),
    isLaunchCheckSettled: isLaunchConfigSettled && isLaunchWorkerSettled,
  });

  return (
    <UpdateContext
      value={{
        isUpdateAvailable,
        updateAction: isUpdateAvailable ? "install" : null,
        isUpdateRequired: isBlocked,
        isUpdating,
        update,
        checkForUpdate: () => {
          didCheckForUpdateRef.current = true;
          void checkServiceWorkerUpdate(registrationRef.current);
        },
      }}
    >
      {children}
    </UpdateContext>
  );
}

function showUpdatingToast() {
  toast.loading(t`Updating trizum...`, {
    action: null,
    id: UPDATE_TOAST_ID,
  });
}
