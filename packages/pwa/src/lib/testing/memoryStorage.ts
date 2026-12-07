import type { Chunk, StorageAdapterInterface } from "@automerge/automerge-repo/slim";

export type MemoryStorage = StorageAdapterInterface & {
  savedDocumentIds: string[];
  /** Returns a frozen copy of what is stored right now, unaffected by a later `repo.shutdown()`. */
  snapshot: () => MemoryStorage;
};

/**
 * An in-memory Automerge storage adapter for tests. Open a second `Repo` on `storage.snapshot()`
 * before shutting down the first repo to check what actually reached storage before shutdown;
 * `savedDocumentIds` records which document each save was for, in order.
 */
export function createMemoryStorage(initialChunks?: Map<string, Chunk>): MemoryStorage {
  const chunks = new Map<string, Chunk>(
    initialChunks
      ? [...initialChunks.entries()].map(([id, chunk]) => [
          id,
          { key: [...chunk.key], data: chunk.data ? new Uint8Array(chunk.data) : undefined },
        ])
      : [],
  );

  const savedDocumentIds: string[] = [];

  function matches(key: string[], prefix: string[]) {
    return prefix.every((segment, index) => key[index] === segment);
  }

  return {
    savedDocumentIds,
    snapshot() {
      return createMemoryStorage(chunks);
    },
    async load(key) {
      return chunks.get(JSON.stringify(key))?.data;
    },
    async save(key, data) {
      savedDocumentIds.push(key[0]!);
      chunks.set(JSON.stringify(key), { key, data });
    },
    async remove(key) {
      chunks.delete(JSON.stringify(key));
    },
    async loadRange(prefix) {
      return [...chunks.values()].filter(({ key }) => matches(key, prefix));
    },
    async removeRange(prefix) {
      for (const [id, { key }] of chunks) {
        if (matches(key, prefix)) chunks.delete(id);
      }
    },
  };
}
