import { browserPreferences, openStorage } from "@trizum/storage";
import { getLogger } from "./log.ts";

export const PARTY_LIST_ID_STORAGE_KEY = "partyListId";
export const NATIVE_AUTH_TOKEN_STORAGE_KEY = "trizumNativeAuthToken";
export const REMEMBERED_ACCOUNT_KEY = "trizumRememberedAccount.v1";
export let preferences = browserPreferences;
export let appStorage: Awaited<ReturnType<typeof openStorage>>;

export async function initializeStorage(showRecovery: () => Promise<void>, open = openStorage) {
  const logger = getLogger("storage");

  try {
    appStorage = await open({
      sessionKey: NATIVE_AUTH_TOKEN_STORAGE_KEY,
      rememberedAccountKey: REMEMBERED_ACCOUNT_KEY,
      documentIdKeys: [PARTY_LIST_ID_STORAGE_KEY],
      onError: (error) =>
        logger.error(
          error.message === "Protected session unavailable"
            ? "Protected session unavailable"
            : "Storage replication failed",
        ),
    });
    preferences = appStorage.preferences;

    return true;
  } catch {
    // Bridge errors can include document keys. Report only the failure stage.
    logger.error("Storage initialization failed");
    await showRecovery();

    return false;
  }
}
