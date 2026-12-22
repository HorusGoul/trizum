import { createContext } from "react";

export type UpdateResult = {
  status: "canceled" | "failed" | "not-allowed" | "started" | "unavailable";
};

/**
 * How a newer version reaches this client:
 * - `install`: the app installs it, or opens the store page that does.
 * - `download`: an Android install outside Google Play; the user downloads the
 *   newest version from wherever they got the app.
 * - `update-os`: the newest version needs a newer iOS than this device runs, so
 *   it can't be installed until the system is updated.
 */
export type UpdateAction = "install" | "download" | "update-os";

export type UpdateCheckResult = "available" | "current" | "failed";

interface UpdateContextType {
  /** An update can be installed or downloaded for this client right now. */
  isUpdateAvailable: boolean;
  /** How a newer version reaches this client, or `null` when there is none. */
  updateAction: UpdateAction | null;
  /**
   * The launch check found this version at or below the operator's
   * forced-update limit with a newer version available, so the app must update
   * before it can be used. Never raised after launch; cleared by later checks.
   */
  isUpdateRequired: boolean;
  isUpdating: boolean;
  update: () => Promise<UpdateResult>;
  checkForUpdate: () => Promise<UpdateCheckResult>;
}

export const UpdateContext = createContext<UpdateContextType>({
  isUpdateAvailable: false,
  updateAction: null,
  isUpdateRequired: false,
  isUpdating: false,
  update: () => Promise.resolve({ status: "unavailable" }),
  checkForUpdate: async () => "failed",
});

/** Updates the user can start from the app: everything but waiting for a newer iOS. */
export function canStartUpdate(action: UpdateAction | null): boolean {
  return action === "install" || action === "download";
}
