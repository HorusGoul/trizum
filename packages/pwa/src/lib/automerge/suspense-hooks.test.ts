import { generateAutomergeUrl, parseAutomergeUrl, Repo } from "@automerge/automerge-repo";
import { MessageChannelNetworkAdapter } from "@automerge/automerge-repo-network-messagechannel";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { documentCache, handleCache, multipleDocumentCache } from "./suspense-hooks.ts";

afterEach(() => {
  vi.useRealTimers();
  multipleDocumentCache.evictAll();
  documentCache.evictAll();
  handleCache.evictAll();
});

function createRepo() {
  const repo = new Repo({ network: [] });
  onTestFinished(() => repo.shutdown());

  return repo;
}

/** Reads until the cache gives up on the document, without waiting out the real retries. */
async function readMissing<T>(read: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pending = read();
  await vi.advanceTimersByTimeAsync(120_000);
  const value = await pending;
  vi.useRealTimers();

  return value;
}

function connect(first: Repo, second: Repo) {
  const { port1, port2 } = new MessageChannel();
  first.networkSubsystem.addNetworkAdapter(new MessageChannelNetworkAdapter(port1));
  second.networkSubsystem.addNetworkAdapter(new MessageChannelNetworkAdapter(port2));
}

test("picks up a document that syncs after it was reported missing, and its later edits", async () => {
  const repo = createRepo();
  const peer = createRepo();
  const source = peer.create({ name: "Trip" });
  const id = source.documentId;

  expect(await readMissing(() => multipleDocumentCache.readAsync(repo, [id]))).toEqual([undefined]);
  expect(await handleCache.readAsync(repo, id)).toBeUndefined();

  const onChange = vi.fn<() => void>();
  onTestFinished(documentCache.subscribe(onChange, repo, id));
  onChange.mockClear();
  connect(repo, peer);

  await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(documentCache.getValueIfCached(repo, id)).toEqual({ name: "Trip" });
  expect(multipleDocumentCache.getValueIfCached(repo, [id])).toEqual([{ name: "Trip" }]);
  expect(handleCache.getValueIfCached(repo, id)?.isReady()).toBe(true);

  source.change((doc) => {
    doc.name = "Summer trip";
  });
  await vi.waitFor(() =>
    expect(documentCache.getValueIfCached(repo, id)).toEqual({ name: "Summer trip" }),
  );

  repo.delete(id);
  expect(documentCache.getValueIfCached(repo, id)).toBeUndefined();
});

test("stops following a missing document once it is evicted", async () => {
  const repo = createRepo();
  const { documentId } = parseAutomergeUrl(generateAutomergeUrl());
  await readMissing(() => documentCache.readAsync(repo, documentId));

  documentCache.evict(repo, documentId);
  handleCache.cache(repo.create({ name: "Late" }), repo, documentId);

  expect(documentCache.getStatus(repo, documentId)).toBe("not-found");
});
