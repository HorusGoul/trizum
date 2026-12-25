import { Repo } from "@automerge/automerge-repo";
import { expect, test } from "vite-plus/test";
import { createMemoryStorage } from "./memoryStorage.ts";
import { withHeldWrite } from "./persistence.ts";

test("rejects a save that acknowledges without writing instead of waiting forever", async ({
  onTestFinished,
}) => {
  const storage = createMemoryStorage();
  const repo = new Repo({ storage, network: [] });
  onTestFinished(() => repo.shutdown());
  const handle = repo.create({ name: "Original" });
  await repo.flush([handle.documentId]);

  await expect(
    withHeldWrite({
      storage,
      documentId: handle.documentId,
      save: async () => {},
      whileHeld() {
        throw new Error("No write started");
      },
    }),
  ).rejects.toThrow("Save settled before the held write was released");
});

test("releases and drains a real flush even if the interrupted-state assertion fails", async ({
  onTestFinished,
}) => {
  const storage = createMemoryStorage();
  const repo = new Repo({ storage, network: [] });
  onTestFinished(() => repo.shutdown());
  const handle = repo.create({ name: "Original" });
  await repo.flush([handle.documentId]);
  storage.savedDocumentIds.length = 0;

  await expect(
    withHeldWrite({
      storage,
      documentId: handle.documentId,
      save() {
        handle.change((doc) => {
          doc.name = "Changed";
        });

        return repo.flush([handle.documentId]);
      },
      whileHeld() {
        expect(storage.savedDocumentIds).toEqual([]);
        throw new Error("Interrupted assertion");
      },
    }),
  ).rejects.toThrow("Interrupted assertion");

  expect(storage.savedDocumentIds).toContain(handle.documentId);
  storage.holdWrites(handle.documentId).release();
});
