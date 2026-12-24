import type { StorageAdapterInterface, StorageKey } from "@automerge/automerge-repo/slim";
import { fromByteArray, toByteArray } from "base64-js";
import { openDB, type DBSchema } from "idb";
import { documentKey, parseDocumentKey, type NativeStorage } from "./native.js";

interface LegacyDatabase extends DBSchema {
  documents: { key: StorageKey | typeof paired; value: { key: StorageKey; binary: Uint8Array } };
}

// Automerge v1 uses array keys exclusively, including for its empty-prefix
// range. A string sentinel is invisible to old clients and survives removeRange([]).
const paired = "trizum.storage.paired-v1";

/** Reconcile before either Repo can read or compact a partial document. */
export async function reconcileDocuments(native: NativeStorage) {
  const db = await openDB<LegacyDatabase>("trizum", 1, {
    upgrade(database) {
      database.createObjectStore("documents");
    },
  });

  try {
    const { entries } = await native.read({ key: documentKey([]), range: true, keysOnly: true });
    const nativeKeys = new Set(entries.map(({ key }) => key));
    const legacyKeys = await db.getAllKeys("documents");
    const isPaired = legacyKeys.includes(paired);
    const pending: StorageKey[] = [];

    for (const key of legacyKeys) {
      if (key === paired) continue;
      const known = nativeKeys.delete(documentKey(key));

      // Snapshot and incremental names are content-addressed. Sync state and
      // generic key/value records can change without changing their name.
      if (known && key.length === 3 && (key[1] === "snapshot" || key[1] === "incremental"))
        continue;
      pending.push(key);
    }

    for (let offset = 0; offset < pending.length; offset += 16) {
      const page = await Promise.all(
        pending.slice(offset, offset + 16).map(async (key) => {
          const row = await db.get("documents", key);

          if (!row) throw new Error("IndexedDB changed during storage reconciliation");

          return { key: documentKey(key), value: fromByteArray(row.binary) };
        }),
      );

      await native.write({ entries: page, insertOnly: false });
    }

    if (isPaired) {
      // Only prune obsolete chunks after all replacement snapshots are durable.
      for (const key of nativeKeys) await native.remove({ key, range: false });
    } else {
      // A purged WebView may already contain new edits from an older app.
      // Restore missing records and mark the pair only after the last write.
      for (const name of nativeKeys) {
        const {
          entries: [row],
        } = await native.read({ key: name, range: false });

        const key = parseDocumentKey(name);
        await db.put("documents", { key, binary: toByteArray(row.value) }, key);
      }

      await db.put("documents", { key: [], binary: new Uint8Array() }, paired);
    }
  } finally {
    db.close();
  }
}

/** Older binaries only write IndexedDB, so commit there first throughout rollout. */
export function dualWriteDocuments(
  primary: StorageAdapterInterface,
  legacy: StorageAdapterInterface,
  onError: (error: Error) => void,
): StorageAdapterInterface {
  let tail = Promise.resolve();
  let active = primary;

  function write(operation: (adapter: StorageAdapterInterface) => Promise<void>) {
    const result = tail.then(async () => {
      await operation(legacy);

      if (active === legacy) return;

      try {
        await operation(primary);
      } catch (error) {
        // Freeze SQLite at its last consistent state. In particular, do not
        // remove old chunks if their replacement snapshot failed to save.
        active = legacy;
        onError(error instanceof Error ? error : new Error("SQLite replication failed"));
      }
    });

    tail = result.catch(() => {});

    return result;
  }

  return {
    load: (key) => tail.then(() => active.load(key)),
    loadRange: (prefix) => tail.then(() => active.loadRange(prefix)),
    save: (key, data) => write((adapter) => adapter.save(key, data)),
    remove: (key) => write((adapter) => adapter.remove(key)),
    removeRange: (prefix) => write((adapter) => adapter.removeRange(prefix)),
  };
}
