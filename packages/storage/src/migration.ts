import type { StorageAdapterInterface, StorageKey } from "@automerge/automerge-repo/slim";
import { fromByteArray, toByteArray } from "base64-js";
import { openDocumentDatabase, paired } from "./indexedDB.js";
import { documentKey, parseDocumentKey, type NativeStorage } from "./native.js";

// A single receipt may exceed the budget. Send it alone and never buffer
// an entire page of photos before checking its size.
const batchBytes = 4 * 1024 * 1024;

/** Reconcile before either Repo can read or compact a partial document. */
export async function reconcileDocuments(native: NativeStorage) {
  const db = await openDocumentDatabase();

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

    let page: { key: string; value: string }[] = [];
    let bytes = 0;

    async function flush() {
      if (!page.length) return;
      await native.write({ entries: page, insertOnly: false });
      page = [];
      bytes = 0;
    }

    for (const key of pending) {
      const row = await db.get("documents", key);

      if (!row) throw new Error("IndexedDB changed during storage reconciliation");

      const name = documentKey(key);
      const size = name.length + 4 * Math.ceil(row.binary.byteLength / 3);

      if (bytes + size > batchBytes) await flush();
      page.push({ key: name, value: fromByteArray(row.binary) });
      bytes += size;

      if (page.length === 16 || bytes >= batchBytes) await flush();
    }

    await flush();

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
  onSnapshot: (id: string) => void,
): StorageAdapterInterface {
  let tail = Promise.resolve();
  let active = primary;

  async function read<T>(operation: (adapter: StorageAdapterInterface) => Promise<T>) {
    await tail;

    if (active === legacy) return operation(legacy);

    try {
      return await operation(primary);
    } catch (error) {
      onError(error instanceof Error ? error : new Error("SQLite read failed"));

      return operation(legacy);
    }
  }

  function write(
    operation: (adapter: StorageAdapterInterface) => Promise<void>,
    snapshotId?: string,
  ) {
    const result = tail.then(async () => {
      await operation(legacy);

      if (active === legacy) return;

      try {
        await operation(primary);

        if (snapshotId) onSnapshot(snapshotId);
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
    load: (key) => read((adapter) => adapter.load(key)),
    loadRange: (prefix) => read((adapter) => adapter.loadRange(prefix)),
    save: (key, data) =>
      write((adapter) => adapter.save(key, data), key[1] === "snapshot" ? key[0] : undefined),
    remove: (key) => write((adapter) => adapter.remove(key)),
    removeRange: (prefix) => write((adapter) => adapter.removeRange(prefix)),
  };
}
