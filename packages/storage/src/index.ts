import { Capacitor, registerPlugin } from "@capacitor/core";
import { reconcileDocuments, dualWriteDocuments } from "./migration.js";
import { createNativeAdapter, type NativeStorage } from "./native.js";
import { browserPreferences, openPreferences } from "./preferences.js";
import { createRecoveringStorage } from "./recoveringStorage.js";

export { browserPreferences, type Preferences } from "./preferences.js";

export { createRecoveringStorage } from "./recoveringStorage.js";

export type { NativeStorage } from "./native.js";

function nativeStorage() {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("TrizumStorage")) return null;

  return registerPlugin<NativeStorage>("TrizumStorage");
}

export async function openStorage({
  sharedKeys,
  sessionKey,
  rememberedAccountKey,
  onError,
  native = nativeStorage(),
  legacyPreferences = browserPreferences,
}: {
  sharedKeys: readonly string[];
  sessionKey: string;
  rememberedAccountKey?: string;
  onError: (error: Error) => void;
  native?: NativeStorage | null;
  legacyPreferences?: typeof browserPreferences;
}) {
  if (!native) {
    return {
      documents: createRecoveringStorage(),
      preferences: legacyPreferences,
      flushPreferences: async () => {},
      usesNativeStorage: false,
      isSessionUnavailable: () => false,
    };
  }

  await reconcileDocuments(native);

  const settings = await openPreferences(
    native,
    legacyPreferences,
    sharedKeys,
    sessionKey,
    onError,
    rememberedAccountKey,
  );

  return {
    ...settings,
    documents: dualWriteDocuments(createNativeAdapter(native), createRecoveringStorage(), onError),
    usesNativeStorage: true,
  };
}
