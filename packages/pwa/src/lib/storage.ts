import { browserPreferences, openStorage } from "@trizum/storage";
import { getLogger } from "./log.ts";

export const PARTY_LIST_ID_STORAGE_KEY = "partyListId";
export const NATIVE_AUTH_TOKEN_STORAGE_KEY = "trizumNativeAuthToken";
export const REMEMBERED_ACCOUNT_KEY = "trizumRememberedAccount.v1";
export let preferences = browserPreferences;
export let appStorage: Awaited<ReturnType<typeof openStorage>>;

export async function initializeStorage() {
  const logger = getLogger("storage");
  appStorage = await openStorage({
    sessionKey: NATIVE_AUTH_TOKEN_STORAGE_KEY,
    rememberedAccountKey: REMEMBERED_ACCOUNT_KEY,
    sharedKeys: [PARTY_LIST_ID_STORAGE_KEY],
    onError: (error) => logger.error("Storage replication failed", { error }),
  });
  preferences = appStorage.preferences;
}
