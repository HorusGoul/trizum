import { preferences } from "#src/lib/storage.ts";
import { z } from "zod";
import { cloudUserSettingsSchema } from "./api/cloudSyncContract.ts";
import type { PartyList } from "#src/models/partyList.js";
import { CloudSyncApiError, trizumApiClient } from "./trizumApiClient";
import type { CloudUserSettings, CloudUserSettingsInput } from "./api/cloudSyncContract";

export type { CloudUserSettings, CloudUserSettingsInput } from "./api/cloudSyncContract";

const CLOUD_USER_SETTINGS_CACHE_KEY_PREFIX = "trizumCloudUserSettings:v1:";
const LAST_CLOUD_USER_SETTINGS_CACHE_KEY = "trizumCloudUserSettings:last:v1";

export interface CachedCloudUserSettings {
  cachedAt: number;
  settings: CloudUserSettings | null;
}

export function getCloudUserSettingsInput(partyList: PartyList): CloudUserSettingsInput {
  return {
    partyListDocumentId: partyList.id,
  };
}

export async function fetchCloudUserSettings() {
  try {
    return await trizumApiClient.cloudSync.getSettings();
  } catch (error) {
    if (error instanceof CloudSyncApiError && error.status === 401) {
      return { settings: null, status: "unauthenticated" as const };
    }

    throw new Error("Failed to load trizum cloud settings.", { cause: error });
  }
}

export async function saveCloudUserSettings(settings: CloudUserSettingsInput) {
  try {
    return await trizumApiClient.cloudSync.saveSettings(settings);
  } catch (error) {
    if (error instanceof CloudSyncApiError && error.status === 401) {
      throw new Error("Sign in before syncing settings.", { cause: error });
    }

    throw new Error("Failed to save trizum cloud settings.", { cause: error });
  }
}

export function readCachedCloudUserSettings(userId: string) {
  try {
    const value = preferences.getItem(getCloudUserSettingsCacheKey(userId));

    if (!value) {
      return null;
    }

    const cachedValue: unknown = JSON.parse(value);

    if (!isCachedCloudUserSettings(cachedValue)) {
      return null;
    }

    return cachedValue;
  } catch {
    return null;
  }
}

export function readLastCachedCloudUserSettings() {
  try {
    const value = preferences.getItem(LAST_CLOUD_USER_SETTINGS_CACHE_KEY);

    if (!value) {
      return null;
    }

    const cachedValue: unknown = JSON.parse(value);

    if (!isCachedCloudUserSettings(cachedValue)) {
      return null;
    }

    return cachedValue;
  } catch {
    return null;
  }
}

export function writeCachedCloudUserSettings(userId: string, settings: CloudUserSettings | null) {
  const cachedSettings = {
    cachedAt: Date.now(),
    settings,
  } satisfies CachedCloudUserSettings;

  try {
    preferences.setItem(getCloudUserSettingsCacheKey(userId), JSON.stringify(cachedSettings));
    preferences.setItem(LAST_CLOUD_USER_SETTINGS_CACHE_KEY, JSON.stringify(cachedSettings));
  } catch {
    // localStorage can be unavailable in restricted browser contexts.
  }
}

export function clearCachedCloudUserSettings(userId: string) {
  try {
    preferences.removeItem(getCloudUserSettingsCacheKey(userId));
    preferences.removeItem(LAST_CLOUD_USER_SETTINGS_CACHE_KEY);
  } catch {
    // localStorage can be unavailable in restricted browser contexts.
  }
}

function getCloudUserSettingsCacheKey(userId: string) {
  return `${CLOUD_USER_SETTINGS_CACHE_KEY_PREFIX}${userId}`;
}

const cachedCloudUserSettingsSchema = z.object({
  cachedAt: z.number(),
  settings: cloudUserSettingsSchema.nullable(),
});

function isCachedCloudUserSettings(value: unknown): value is CachedCloudUserSettings {
  return cachedCloudUserSettingsSchema.safeParse(value).success;
}
