import { Repo, type DocHandle, type DocumentId } from "@automerge/automerge-repo";
import { expect, type TestContext } from "vite-plus/test";
import type { Party } from "#src/models/party.ts";
import type { MemoryStorage } from "./memoryStorage.ts";

/** Capture storage immediately, before shutdown or any late peer delivery can flush it. */
export function openSnapshot(
  storage: MemoryStorage,
  onTestFinished: TestContext["onTestFinished"],
) {
  const reopened = new Repo({ storage: storage.snapshot(), network: [] });
  onTestFinished(() => reopened.shutdown());

  return reopened;
}

/** Run the interleaving only once the real write is blocked. Always drain the operation. */
export async function withHeldWrite<T>({
  storage,
  documentId,
  save,
  whileHeld,
}: {
  storage: MemoryStorage;
  documentId: DocumentId;
  save: () => Promise<T>;
  whileHeld: () => void | Promise<void>;
}) {
  const write = storage.holdWrites(documentId);
  const pending = Promise.resolve().then(save);
  let settled = false;

  function markSettled() {
    settled = true;
  }

  const finished = pending.then(markSettled, markSettled);

  try {
    await Promise.race([write.started, finished]);

    if (!settled) await whileHeld();

    if (settled) throw new Error("Save settled before the held write was released");
  } finally {
    write.release();
    await finished;
  }

  return pending;
}

export const peerDeliveryOrders = ["before", "after"] as const;

/** Start the peer from a failed attempt's durable party. Deliver its edit either before the
 * retry or only after reopening the retry's stored state. Both replicas must converge. */
export async function retryWithPeerEdit<T, Edit>({
  storage,
  onTestFinished,
  party,
  delivery,
  edit,
  retry,
}: {
  storage: MemoryStorage;
  onTestFinished: TestContext["onTestFinished"];
  party: DocHandle<Party>;
  delivery: (typeof peerDeliveryOrders)[number];
  edit: (peer: Repo, peerParty: DocHandle<Party>) => Edit | Promise<Edit>;
  retry: () => Promise<T>;
}) {
  const peer = openSnapshot(storage, onTestFinished);
  const peerParty = await peer.find<Party>(party.documentId);
  const peerResult = await edit(peer, peerParty);

  if (delivery === "before") party.merge(peerParty);

  const result = await retry();
  const reopened = openSnapshot(storage, onTestFinished);
  const persisted = await reopened.find<Party>(party.documentId);
  expect(persisted.doc().participants).toEqual(party.doc().participants);

  if (delivery === "after") persisted.merge(peerParty);
  peerParty.merge(persisted);
  expect(peerParty.doc()).toEqual(persisted.doc());

  return { result, peerResult, reopened, merged: persisted.doc() };
}
