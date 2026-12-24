import type { StorageAdapterInterface, StorageKey } from "@automerge/automerge-repo/slim";
import { openDB, type DBSchema } from "idb";

// Automerge v1 uses array keys exclusively. Even the empty-prefix range
// excludes this string, so older clients never read or delete the marker.
export const paired = "trizum.storage.paired-v1";

interface LegacyDatabase extends DBSchema {
  documents: { key: StorageKey | typeof paired; value: { key: StorageKey; binary: Uint8Array } };
}

export function openDocumentDatabase() {
  return openDB<LegacyDatabase>("trizum", 1, {
    upgrade(database) {
      database.createObjectStore("documents");
    },
  });
}

function range(prefix: StorageKey) {
  return IDBKeyRange.bound(prefix, [...prefix, "\uffff"]);
}

// Preserve the Automerge IndexedDB format. idb's write shortcuts wait for
// transaction completion and reject on abort even after request success.
export function createIndexedDBAdapter(): StorageAdapterInterface {
  const database = openDocumentDatabase();

  return {
    async load(key) {
      const db = await database;

      return (await db.get("documents", key))?.binary;
    },
    async loadRange(prefix) {
      const db = await database;
      const rows = await db.getAll("documents", range(prefix));

      return rows.map(({ key, binary }) => ({ key, data: binary }));
    },
    async save(key, binary) {
      const db = await database;
      await db.put("documents", { key, binary }, key);
    },
    async remove(key) {
      const db = await database;
      await db.delete("documents", key);
    },
    async removeRange(prefix) {
      const db = await database;
      await db.delete("documents", range(prefix));
    },
  };
}
