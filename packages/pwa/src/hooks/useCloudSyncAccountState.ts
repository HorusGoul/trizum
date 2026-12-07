import { t } from "@lingui/core/macro";
import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { useEffect, useReducer, useRef, type RefObject } from "react";
import { toast } from "sonner";
import { fetchLinkedAuthAccounts, type LinkedAuthAccount } from "#src/lib/auth-client.ts";
import {
  fetchCloudUserSettings,
  getCloudUserSettingsInput,
  saveCloudUserSettings,
  writeCachedCloudUserSettings,
  type CloudUserSettings,
} from "#src/lib/cloudSyncSettings.ts";
import {
  hasLocalPartyListData,
  readCachedCloudAccountState,
  writeCachedCloudAccountState,
} from "#src/lib/cloudSyncRouteState.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { setPartyListId, type PartyList } from "#src/models/partyList.js";
import { setAnalyticsEnabled, trackCloudSyncActivated } from "#src/lib/analytics.ts";

const CLOUD_ACCOUNT_STATE_POLL_INTERVAL_MS = 30_000;

function requireCloudPartyList(partyList: PartyList | undefined): PartyList {
  if (!partyList) {
    throw new Error("Cloud party list is unavailable");
  }

  return partyList;
}

/**
 * Whether this device's party list is registered with trizum cloud: `synced` once the
 * account's cloud settings point at it, `failed` when loading or registering failed, and
 * `pending` while that is still being worked out (or while the user chooses which data to keep).
 */
export type CloudSyncStatus = "pending" | "synced" | "failed";

interface CloudSyncAccountState {
  cloudSettings: CloudUserSettings | null;
  hasAccountStateError: boolean;
  isAccountStateResolved: boolean;
  /** Bumped to load the account state again after a failure. */
  loadAttempt: number;
  isCloudSyncSwitchOpen: boolean;
  linkedAccounts: LinkedAuthAccount[];
}

type CloudSyncAccountStateAction =
  | { type: "cleared" }
  | {
      type: "accountChanged";
      cloudSettings: CloudUserSettings | null;
      linkedAccounts: LinkedAuthAccount[];
    }
  | {
      type: "accountDataLoaded";
      cloudSettings: CloudUserSettings | null;
      linkedAccounts: LinkedAuthAccount[];
    }
  | { type: "accountDataResolved" }
  | { type: "accountDataFailed" }
  | { type: "retried" }
  | { type: "cloudSettingsActivated"; cloudSettings: CloudUserSettings }
  | { type: "linkedAccountsSaved"; linkedAccounts: LinkedAuthAccount[] }
  | { type: "switchOpenChanged"; isOpen: boolean };

const initialCloudSyncAccountState: CloudSyncAccountState = {
  cloudSettings: null,
  hasAccountStateError: false,
  isAccountStateResolved: false,
  loadAttempt: 0,
  isCloudSyncSwitchOpen: false,
  linkedAccounts: [],
};

function cloudSyncAccountStateReducer(
  state: CloudSyncAccountState,
  action: CloudSyncAccountStateAction,
): CloudSyncAccountState {
  switch (action.type) {
    case "cleared":
      return { ...initialCloudSyncAccountState, loadAttempt: state.loadAttempt };

    case "accountChanged":
      return {
        ...state,
        cloudSettings: action.cloudSettings,
        hasAccountStateError: false,
        isAccountStateResolved: false,
        isCloudSyncSwitchOpen: false,
        linkedAccounts: action.linkedAccounts,
      };

    case "accountDataLoaded":
      return {
        ...state,
        cloudSettings: action.cloudSettings,
        hasAccountStateError: false,
        isAccountStateResolved: true,
        linkedAccounts: action.linkedAccounts,
      };

    case "accountDataResolved":
      return {
        ...state,
        isAccountStateResolved: true,
      };

    case "accountDataFailed":
      return {
        ...state,
        hasAccountStateError: true,
        isAccountStateResolved: true,
      };

    case "retried":
      return {
        ...state,
        hasAccountStateError: false,
        loadAttempt: state.loadAttempt + 1,
      };

    case "cloudSettingsActivated":
      return {
        ...state,
        cloudSettings: action.cloudSettings,
        isCloudSyncSwitchOpen: false,
      };

    case "linkedAccountsSaved":
      return {
        ...state,
        linkedAccounts: action.linkedAccounts,
      };

    case "switchOpenChanged":
      return {
        ...state,
        isCloudSyncSwitchOpen: action.isOpen,
      };
  }
}

async function readCloudPartyList(
  repo: Parameters<typeof documentCache.readAsync>[0],
  id: PartyList["id"],
) {
  // SAFETY: This gateway reads only IDs supplied by the cloud party-list settings contract.
  return (await documentCache.readAsync(repo, id)) as PartyList | undefined;
}

const cloudAccountServices = {
  fetchLinkedAuthAccounts,
  fetchCloudUserSettings,
  saveCloudUserSettings,
  getCloudUserSettingsInput,
  writeCachedCloudUserSettings,
  readCachedCloudAccountState,
  writeCachedCloudAccountState,
  hasLocalPartyListData,
  setPartyListId,
  setAnalyticsEnabled,
  trackCloudSyncActivated,
  readPartyList: readCloudPartyList,
};

/** Bind account I/O once; each hook invocation still owns its own React lifecycle. */
export function createUseCloudSyncAccountState(
  overrides: Partial<typeof cloudAccountServices> = {},
) {
  const {
    fetchLinkedAuthAccounts,
    fetchCloudUserSettings,
    saveCloudUserSettings,
    getCloudUserSettingsInput,
    writeCachedCloudUserSettings,
    readCachedCloudAccountState,
    writeCachedCloudAccountState,
    hasLocalPartyListData,
    setPartyListId,
    setAnalyticsEnabled,
    trackCloudSyncActivated,
    readPartyList,
  } = { ...cloudAccountServices, ...overrides };

  function useCloudSyncAccountState({
    isOffline,
    isSignInSuccessVisibleRef,
    onCloudDataActivated,
    partyList,
    userId,
  }: {
    isOffline: boolean;
    isSignInSuccessVisibleRef: RefObject<boolean>;
    onCloudDataActivated: (shouldDelay: boolean) => void;
    partyList: PartyList;
    userId: string | undefined;
  }) {
    const repo = useRepo();

    const [state, dispatch] = useReducer(
      cloudSyncAccountStateReducer,
      initialCloudSyncAccountState,
    );

    const {
      cloudSettings,
      hasAccountStateError,
      isAccountStateResolved,
      isCloudSyncSwitchOpen,
      linkedAccounts,
      loadAttempt,
    } = state;

    const partyListRef = useRef(partyList);
    const onCloudDataActivatedRef = useRef(onCloudDataActivated);
    const linkedProviderIds = new Set(linkedAccounts.map((account) => account.providerId));
    const hasPasswordAccount = linkedProviderIds.has("credential");

    useEffect(() => {
      partyListRef.current = partyList;
    }, [partyList]);

    useEffect(() => {
      onCloudDataActivatedRef.current = onCloudDataActivated;
    }, [onCloudDataActivated]);

    useEffect(() => {
      if (!userId) {
        dispatch({ type: "cleared" });

        return;
      }

      let isCancelled = false;
      const currentUserId = userId;
      const cachedAccountState = readCachedCloudAccountState(currentUserId);

      async function loadAccountState({
        showErrorToast,
        showStartToast,
      }: {
        showErrorToast: boolean;
        showStartToast: boolean;
      }) {
        try {
          const currentPartyList = partyListRef.current;

          const [accounts, { settings }] = await Promise.all([
            fetchLinkedAuthAccounts(),
            fetchCloudUserSettings(),
          ]);

          if (isCancelled) {
            return;
          }

          let activeSettings = settings;

          if (!activeSettings) {
            const { settings: savedSettings } = await saveCloudUserSettings(
              getCloudUserSettingsInput(currentPartyList),
            );

            if (isCancelled) {
              return;
            }

            activeSettings = savedSettings;

            if (showStartToast) {
              toast.success(t`trizum cloud started`);
            }
          }

          let cloudAnalyticsEnabled = true;

          if (
            activeSettings &&
            isValidDocumentId(activeSettings.partyListDocumentId) &&
            activeSettings.partyListDocumentId !== currentPartyList.id
          ) {
            // SAFETY: The ID belongs to the cloud settings party-list field and passed document-ID validation; the cache erases document types.
            const cloudPartyList = await readPartyList(repo, activeSettings.partyListDocumentId);

            if (isCancelled) {
              return;
            }

            cloudAnalyticsEnabled =
              requireCloudPartyList(cloudPartyList).usageAnalyticsEnabled !== false;
          }

          dispatch({
            type: "accountDataLoaded",
            cloudSettings: activeSettings,
            linkedAccounts: accounts,
          });
          writeCachedCloudUserSettings(currentUserId, activeSettings);
          writeCachedCloudAccountState(currentUserId, {
            cloudSettings: activeSettings,
            linkedAccounts: accounts,
          });

          if (!activeSettings) {
            return;
          }

          if (!isValidDocumentId(activeSettings.partyListDocumentId)) {
            dispatch({ type: "accountDataFailed" });
            toast.error(t`trizum cloud data is invalid`);

            return;
          }

          if (activeSettings.partyListDocumentId === currentPartyList.id) {
            return;
          }

          if (hasLocalPartyListData(currentPartyList)) {
            dispatch({ type: "switchOpenChanged", isOpen: true });

            return;
          }

          if (!cloudAnalyticsEnabled) setAnalyticsEnabled(false);
          setPartyListId(activeSettings.partyListDocumentId);
          dispatch({ type: "cloudSettingsActivated", cloudSettings: activeSettings });
          writeCachedCloudUserSettings(currentUserId, activeSettings);
          writeCachedCloudAccountState(currentUserId, {
            cloudSettings: activeSettings,
            linkedAccounts: accounts,
          });
          toast.success(t`trizum cloud enabled on this device`);
          onCloudDataActivatedRef.current(isSignInSuccessVisibleRef.current);
        } catch {
          if (!isCancelled) {
            dispatch({ type: "accountDataFailed" });

            if (showErrorToast) {
              toast.error(t`Could not load trizum cloud state`);
            }
          }
        }
      }

      dispatch({
        type: "accountChanged",
        linkedAccounts: cachedAccountState?.linkedAccounts ?? [],
        cloudSettings: cachedAccountState?.cloudSettings ?? null,
      });

      if (isOffline) {
        dispatch({ type: "accountDataResolved" });

        return;
      }

      void loadAccountState({
        showErrorToast: !cachedAccountState,
        showStartToast: true,
      });

      const intervalId = window.setInterval(() => {
        void loadAccountState({ showErrorToast: false, showStartToast: false });
      }, CLOUD_ACCOUNT_STATE_POLL_INTERVAL_MS);

      return () => {
        isCancelled = true;
        window.clearInterval(intervalId);
      };
      // loadAttempt only changes to load again after a failure.
    }, [isOffline, isSignInSuccessVisibleRef, loadAttempt, repo, userId]);

    function saveLinkedAccounts(accounts: LinkedAuthAccount[]) {
      dispatch({ type: "linkedAccountsSaved", linkedAccounts: accounts });

      if (userId) {
        writeCachedCloudAccountState(userId, {
          cloudSettings,
          linkedAccounts: accounts,
        });
      }
    }

    function clearCloudSyncState() {
      dispatch({ type: "cleared" });
    }

    async function activateCloudSyncOnDevice(settings: CloudUserSettings | null = cloudSettings) {
      if (!settings) {
        toast.message(t`trizum cloud is not set up yet`);

        return;
      }

      if (!isValidDocumentId(settings.partyListDocumentId)) {
        toast.error(t`trizum cloud data is invalid`);

        return;
      }

      if (settings.partyListDocumentId === partyList.id) {
        toast.message(t`This device is already using trizum cloud`);

        return;
      }

      // SAFETY: The ID belongs to the cloud settings party-list field and passed document-ID validation; the cache erases document types.
      const cloudPartyList = await readPartyList(repo, settings.partyListDocumentId);

      if (!cloudPartyList) {
        toast.error(t`Could not load trizum cloud state`);

        return;
      }

      // Apply the destination's opt-out before switching can trigger router events.
      if (cloudPartyList.usageAnalyticsEnabled === false) setAnalyticsEnabled(false);
      setPartyListId(settings.partyListDocumentId);

      if (
        partyList.usageAnalyticsEnabled !== false &&
        cloudPartyList.usageAnalyticsEnabled !== false
      ) {
        trackCloudSyncActivated(settings.partyListDocumentId);
      }

      if (userId) {
        dispatch({ type: "cloudSettingsActivated", cloudSettings: settings });
        writeCachedCloudUserSettings(userId, settings);
        writeCachedCloudAccountState(userId, {
          cloudSettings: settings,
          linkedAccounts,
        });
      } else {
        dispatch({ type: "cloudSettingsActivated", cloudSettings: settings });
      }

      toast.success(t`trizum cloud enabled on this device`);
      onCloudDataActivatedRef.current(isSignInSuccessVisibleRef.current);
    }

    const syncStatus: CloudSyncStatus = hasAccountStateError
      ? "failed"
      : isAccountStateResolved &&
          cloudSettings !== null &&
          cloudSettings.partyListDocumentId === partyList.id
        ? "synced"
        : "pending";

    return {
      activateCloudSyncOnDevice,
      clearCloudSyncState,
      cloudSettings,
      hasAccountStateError,
      hasPasswordAccount,
      isAccountStateResolved,
      isCloudSyncSwitchOpen,
      linkedProviderIds,
      /** Loads the account state again, registering this device's data if it still is not. */
      retryAccountState: () => dispatch({ type: "retried" }),
      saveLinkedAccounts,
      setIsCloudSyncSwitchOpen: (isOpen: boolean) =>
        dispatch({ type: "switchOpenChanged", isOpen }),
      syncStatus,
    };
  }

  return useCloudSyncAccountState;
}

export const useCloudSyncAccountState = createUseCloudSyncAccountState();
