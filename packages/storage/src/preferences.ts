import { fromByteArray, toByteArray } from "base64-js";
import type { NativeStorage } from "./native.js";

export type Preferences = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// Resolve lazily. Some browser contexts throw even when accessing window.localStorage.
export const browserPreferences: Preferences = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

const preferenceKey = (key: string) => "preferences/" + encodeURIComponent(key) + "/";
const pendingKey = (key: string) => "trizum.storage.pending:" + key;
const mirroredKey = (key: string) => "trizum.storage.mirrored:" + key;

export async function openPreferences(
  native: NativeStorage,
  legacy: Preferences,
  sharedKeys: readonly string[],
  sessionKey: string,
  onError: (error: Error) => void,
  rememberedAccountKey?: string,
) {
  const values = new Map<string, string | null>();
  const pending = new Map<string, Promise<void>>();

  // A full WebView must not prevent a native write, especially sign-out.
  function mirror(operation: () => void) {
    try {
      operation();
    } catch (error) {
      onError(error instanceof Error ? error : new Error("Preference replication failed"));
    }
  }

  function writeLocal(key: string, value: string | null) {
    if (value === null) legacy.removeItem(key);
    else legacy.setItem(key, value);
  }

  // Keychain items can outlive an installation. Only restore one after this
  // installation has successfully initialized its own protected session.
  const checkpoint = "migration/preferences-v1/" + encodeURIComponent(sessionKey) + "/";
  let initialized = (await native.read({ key: checkpoint, range: false })).entries.length > 0;

  async function persist(key: string, value: string | null) {
    if (key === sessionKey) {
      await native.writeSession({ token: value ?? undefined });

      if (!initialized) {
        await native.write({ entries: [{ key: checkpoint, value: "" }], insertOnly: true });
        initialized = true;
      }
    } else if (value === null) {
      await native.remove({ key: preferenceKey(key), range: false });
    } else {
      await native.write({
        entries: [
          { key: preferenceKey(key), value: fromByteArray(new TextEncoder().encode(value)) },
        ],
        insertOnly: false,
      });
    }
  }

  let sessionUnavailable = false;
  const oldToken = legacy.getItem(sessionKey);
  const interrupted = legacy.getItem(pendingKey(sessionKey)) !== null;
  // Older binaries clear their remembered account on sign-out. Only record
  // its presence so a downgrade cannot silently restore the previous session.
  const accountMarker = "trizum.storage.remembered";
  const hasAccount = rememberedAccountKey && legacy.getItem(rememberedAccountKey) !== null;
  const signedOut = rememberedAccountKey && !hasAccount && legacy.getItem(accountMarker) !== null;

  try {
    if (oldToken !== null || interrupted || signedOut || !initialized) {
      if (signedOut && oldToken === null) mirror(() => legacy.setItem(pendingKey(sessionKey), "1"));
      await persist(sessionKey, oldToken);
      values.set(sessionKey, oldToken);

      if (oldToken !== null) legacy.removeItem(sessionKey);

      if (interrupted || signedOut) legacy.removeItem(pendingKey(sessionKey));
    } else {
      values.set(sessionKey, (await native.readSession()).token ?? null);
    }

    if (rememberedAccountKey) mirror(() => writeLocal(accountMarker, hasAccount ? "1" : null));
  } catch {
    // A locked or unreadable credential must not block local documents.
    // Leave the protected value and any outstanding migration for a retry.
    // A failed clear still means signed out. A failed read or migration
    // leaves the last display identity usable without granting a session.
    sessionUnavailable = !interrupted && !signedOut && (initialized || oldToken !== null);
    values.set(sessionKey, null);
    onError(new Error("Protected session unavailable"));
  }

  for (const key of sharedKeys) {
    if (key === sessionKey) continue;
    const { entries } = await native.read({ key: preferenceKey(key), range: false });
    const stored = entries.length ? new TextDecoder().decode(toByteArray(entries[0].value)) : null;
    const previous = legacy.getItem(key);
    const mirrored = legacy.getItem(mirroredKey(key));
    // A changed local copy came from an older app. If the entire WebView
    // was purged, both the value and the marker are absent.
    const changed = mirrored === null ? previous !== null : mirrored !== JSON.stringify(previous);
    const useLegacy = changed || legacy.getItem(pendingKey(key)) !== null;
    const value = useLegacy ? previous : stored;
    values.set(key, value);

    if (value !== stored) await persist(key, value);
    mirror(() => {
      if (value !== previous) writeLocal(key, value);
      legacy.setItem(mirroredKey(key), JSON.stringify(value));
      legacy.removeItem(pendingKey(key));
    });
  }

  function update(key: string, value: string | null) {
    if (!values.has(key)) {
      writeLocal(key, value);

      if (key === rememberedAccountKey) mirror(() => writeLocal(accountMarker, value ? "1" : null));

      return;
    }

    if (key === sessionKey) sessionUnavailable = false;
    values.set(key, value);
    mirror(() => {
      writeLocal(key, key === sessionKey ? null : value);
      legacy.setItem(pendingKey(key), "1");
    });
    const previous = pending.get(key) ?? Promise.resolve();

    const write = previous
      .catch(() => {})
      .then(async () => {
        await persist(key, value);

        if (pending.get(key) === write) {
          mirror(() => {
            if (key !== sessionKey) legacy.setItem(mirroredKey(key), JSON.stringify(value));
            legacy.removeItem(pendingKey(key));
          });
          pending.delete(key);
        }
      });

    pending.set(key, write);
    void write.catch(onError);
  }

  const preferences: Preferences = {
    getItem: (key) => (values.has(key) ? values.get(key)! : legacy.getItem(key)),
    setItem: (key, value) => update(key, value),
    removeItem: (key) => update(key, null),
  };

  return {
    preferences,
    isSessionUnavailable: () => sessionUnavailable,
    async flushPreferences() {
      await Promise.all(pending.values());
    },
  };
}
