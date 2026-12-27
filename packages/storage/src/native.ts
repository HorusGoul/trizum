import type { StorageAdapterInterface, StorageKey } from "@automerge/automerge-repo/slim";
import { fromByteArray, toByteArray } from "base64-js";

interface Entry {
  key: string;
  value: string;
}

/** Only the Capacitor transport uses base64. SQLite stores the original bytes. */
export interface NativeStorage {
  readSession(): Promise<{ token?: string }>;
  writeSession(options: { token?: string }): Promise<void>;
  read(options: { key: string; range: boolean; keysOnly?: boolean }): Promise<{ entries: Entry[] }>;
  write(options: { entries: Entry[]; insertOnly: boolean }): Promise<void>;
  remove(options: { key: string; range: boolean }): Promise<void>;
}

// Terminating every component makes a string prefix match whole path segments,
// including empty strings. The namespace also isolates an empty Automerge prefix.
export function documentKey(key: StorageKey) {
  return "documents/" + key.map((part) => encodeURIComponent(part) + "/").join("");
}

export function parseDocumentKey(key: string) {
  return key.split("/").slice(1, -1).map(decodeURIComponent);
}

export function createNativeAdapter(native: NativeStorage): StorageAdapterInterface {
  return {
    async load(key) {
      const { entries } = await native.read({ key: documentKey(key), range: false });

      return entries[0] && toByteArray(entries[0].value);
    },
    save(key, data) {
      return native.write({
        entries: [{ key: documentKey(key), value: fromByteArray(data) }],
        insertOnly: false,
      });
    },
    remove: (key) => native.remove({ key: documentKey(key), range: false }),
    async loadRange(prefix) {
      const { entries } = await native.read({ key: documentKey(prefix), range: true });

      return entries.map(({ key, value }) => ({
        key: parseDocumentKey(key),
        data: toByteArray(value),
      }));
    },
    removeRange: (prefix) => native.remove({ key: documentKey(prefix), range: true }),
  };
}
