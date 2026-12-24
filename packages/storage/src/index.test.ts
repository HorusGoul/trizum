/// <reference types="node" />
import "fake-indexeddb/auto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { Repo } from "@automerge/automerge-repo";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { openStorage, type NativeStorage, type Preferences } from "./index.js";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fixture(documentIdKeys: string[] = []) {
  const local = new Map<string, string>();

  const legacyPreferences: Preferences = {
    getItem: (key) => local.get(key) ?? null,
    setItem: (key, value) => local.set(key, value),
    removeItem: (key) => local.delete(key),
  };

  const rows = new Map<string, string>();
  let token: string | undefined;

  const native: NativeStorage = {
    async read({ key, range }) {
      const entries = [];

      for (const [name, value] of rows) {
        if (range ? name.startsWith(key) : name === key) entries.push({ key: name, value });
      }

      return { entries };
    },
    async write({ entries, insertOnly }) {
      for (const { key, value } of entries) {
        if (!insertOnly || !rows.has(key)) rows.set(key, value);
      }
    },
    async remove({ key, range }) {
      for (const name of rows.keys()) {
        if (range ? name.startsWith(key) : name === key) rows.delete(name);
      }
    },
    async readSession() {
      return { token };
    },
    async writeSession(value) {
      token = value.token;
    },
  };

  const onError = vi.fn<(error: Error) => void>();

  const options = {
    legacyPreferences,
    sharedKeys: ["partyListId"],
    documentIdKeys,
    sessionKey: "token",
    rememberedAccountKey: "user",
    onError,
  };

  return {
    local,
    legacyPreferences,
    rows,
    native,
    onError,
    openWeb: () => openStorage({ ...options, native: null }),
    openNative: () => openStorage({ ...options, native }),
  };
}

// Exercise the exact iOS C ABI when running the native suite. Only OS session
// access remains a test double. Normal web tests do not require a Rust toolchain.
async function useRustDatabase(native: NativeStorage) {
  const { dlopen, suffix, toString } = await import("node:ffi");

  const { lib, functions } = dlopen(`./rust/target/debug/libtrizum_storage.${suffix}`, {
    trizum_storage: { arguments: ["string", "string"], return: "pointer" },
    trizum_storage_free: { arguments: ["pointer"] },
  });

  const dir = mkdtempSync(join(tmpdir(), "trizum-storage-"));
  onTestFinished(() => {
    lib.close();
    rmSync(dir, { recursive: true });
  });

  function execute(request: { operation: "read" | "write" | "remove" }) {
    const result = functions.trizum_storage(join(dir, "test.sqlite"), JSON.stringify(request));

    if (!result) throw new Error("Rust storage rejected the request");

    try {
      return toString(result)!;
    } finally {
      functions.trizum_storage_free(result);
    }
  }

  native.read = async (options) => ({
    entries: JSON.parse(execute({ operation: "read", ...options })),
  });
  native.write = async (options) => {
    execute({ operation: "write", ...options });
  };

  native.remove = async (options) => {
    execute({ operation: "remove", ...options });
  };
}

test("imports a real IndexedDB document, edits it, flushes and reopens both stores independently", async () => {
  const { openWeb, openNative, local, native } = fixture(["partyListId"]);

  if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
  const web = await openWeb();
  const first = new Repo({ network: [], storage: web.documents });
  const initial = { name: "before", pinned: { a: true }, parties: ["a", "b"] };
  const list = first.create(initial);
  const id = list.documentId;
  web.preferences.setItem("partyListId", id);
  await first.flush();
  await first.shutdown();

  const mobile = await openNative();
  expect(mobile.preferences.getItem("partyListId")).toBe(id);
  const second = new Repo({ network: [], storage: mobile.documents });
  const restored = await second.find<typeof initial>(id);
  expect(restored.doc().name).toBe("before");
  restored.change((doc) => {
    doc.name = "after";
    doc.parties.pop();
  });
  await second.flush();
  await second.shutdown();

  const expected = { name: "after", pinned: { a: true }, parties: ["a"] };
  const rollback = new Repo({ network: [], storage: web.documents });
  expect((await rollback.find(id)).doc()).toEqual(expected);
  await rollback.shutdown();

  vi.stubGlobal("indexedDB", new IDBFactory());
  local.clear();
  const reopened = await openNative();
  expect(reopened.preferences.getItem("partyListId")).toBe(id);
  const third = new Repo({ network: [], storage: reopened.documents });
  expect((await third.find(id)).doc()).toEqual(expected);
  await third.shutdown();
  const recoveredWeb = await openWeb();
  const fourth = new Repo({ network: [], storage: recoveredWeb.documents });
  expect((await fourth.find(id)).doc()).toEqual(expected);
  await fourth.shutdown();
});

test("retries a partial import and picks up mutable records and deletions from older builds", async () => {
  const { openWeb, openNative, native, rows } = fixture();
  const { documents } = await openWeb();

  for (let i = 0; i < 20; i++) await documents.save(["records", String(i)], Uint8Array.of(i));

  const write = native.write;
  vi.spyOn(native, "write").mockImplementationOnce(write).mockRejectedValueOnce(new Error("full"));
  await expect(openNative()).rejects.toThrow("full");
  expect(rows.size).toBe(16);
  await documents.save(["records", "0"], Uint8Array.of(0, 1));
  const mobile = await openNative();
  expect(await mobile.documents.loadRange(["records"])).toHaveLength(20);
  expect(await mobile.documents.load(["records", "0"])).toEqual(Uint8Array.of(0, 1));
  await documents.removeRange([]);
  expect(await (await openNative()).documents.loadRange([])).toEqual([]);
});

test("isolates paths, empty values, binary slices, and preferences across exact and range operations", async () => {
  const { openNative, openWeb } = fixture();
  const { documents, preferences, flushPreferences } = await openNative();
  preferences.setItem("partyListId", "a");
  await flushPreferences();
  const key = ["a/b", "", "🍊%_"];
  const data = Uint8Array.of(5, 0, 255, 7).subarray(1, 3);
  await documents.save(key, data);
  await documents.save(["a/b"], new Uint8Array());
  await documents.save(["a", "b"], data);
  expect(await documents.load(["a/b"])).toEqual(new Uint8Array());
  await documents.remove(["a/b"]);
  expect(await documents.loadRange(["a/b"])).toEqual([{ key, data }]);
  await documents.removeRange(["a/b"]);
  expect(await documents.load(key)).toBeUndefined();
  expect(await documents.load(["a", "b"])).toEqual(data);
  await documents.removeRange([]);
  expect(await (await openWeb()).documents.loadRange([])).toEqual([]);
  expect((await openNative()).preferences.getItem("partyListId")).toBe("a");
});

test("keeps unmigrated keys local and moves the bearer token only to protected storage", async () => {
  const { openNative, native, rows, local } = fixture();
  local.set("token", "initial");
  const { preferences, flushPreferences } = await openNative();
  expect(local.has("token")).toBe(false);
  expect(preferences.getItem("token")).toBe("initial");
  preferences.setItem("token", "renewed");
  preferences.setItem("cache", "old");
  preferences.setItem("partyListId", "a");
  preferences.removeItem("partyListId");
  preferences.setItem("partyListId", "b");
  expect(preferences.getItem("partyListId")).toBe("b");
  await flushPreferences();
  expect(local).toEqual(
    new Map([
      ["cache", "old"],
      ["partyListId", "b"],
      ["trizum.storage.mirrored:partyListId", JSON.stringify("b")],
    ]),
  );
  expect(await native.readSession()).toEqual({ token: "renewed" });
  expect([...rows.keys()].filter((key) => !key.startsWith("migration/"))).toEqual([
    "preferences/partyListId/",
  ]);
  preferences.removeItem("token");
  await flushPreferences();
  expect((await openNative()).preferences.getItem("token")).toBeNull();
});

test("replays a failed preference write and a pending sign-out on the next launch", async () => {
  const { openNative, native, onError } = fixture();
  const { preferences, flushPreferences } = await openNative();
  preferences.setItem("partyListId", "existing");
  preferences.setItem("token", "old");
  await flushPreferences();
  vi.spyOn(native, "write").mockRejectedValueOnce(new Error("full"));
  vi.spyOn(native, "writeSession").mockRejectedValueOnce(new Error("locked"));
  preferences.setItem("partyListId", "updated");
  preferences.removeItem("token");
  await expect(flushPreferences()).rejects.toThrow(/full|locked/);
  expect(onError).toHaveBeenCalledTimes(2);
  const reopened = await openNative();
  expect(reopened.preferences.getItem("partyListId")).toBe("updated");
  expect(reopened.preferences.getItem("token")).toBeNull();
  expect((await native.readSession()).token).toBeUndefined();
});

test("keeps the original token until the protected store accepts the migration", async () => {
  const { local, native, openNative } = fixture();
  local.set("token", "previous");
  await openNative();
  local.set("token", "existing");
  vi.spyOn(native, "writeSession").mockRejectedValueOnce(new Error("replacement failed"));
  expect((await openNative()).preferences.getItem("token")).toBeNull();
  expect((await native.readSession()).token).toBe("previous");
  expect(local.get("token")).toBe("existing");
  expect((await openNative()).preferences.getItem("token")).toBe("existing");
  expect(local.has("token")).toBe(false);
});

test("clears the session even when localStorage is full", async () => {
  const { openNative, legacyPreferences, native, onError } = fixture();
  const { preferences, flushPreferences } = await openNative();
  preferences.setItem("token", "old");
  await flushPreferences();
  vi.spyOn(legacyPreferences, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  preferences.removeItem("token");
  expect(preferences.getItem("token")).toBeNull();
  await flushPreferences();
  expect((await native.readSession()).token).toBeUndefined();
  expect(onError).toHaveBeenCalledOnce();
});

test("rejects failed IndexedDB writes before changing SQLite and keeps the queue usable", async () => {
  const { openNative, openWeb, native } = fixture();
  const { documents } = await openNative();
  const write = vi.spyOn(native, "write");

  const idb = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
    throw new DOMException("disabled", "SecurityError");
  });

  await expect(documents.save(["doc"], Uint8Array.of(0))).rejects.toThrow("disabled");
  expect(write).not.toHaveBeenCalled();
  idb.mockRestore();
  await documents.save(["doc"], Uint8Array.of(1));
  expect(await documents.load(["doc"])).toEqual(Uint8Array.of(1));
  expect(await (await openWeb()).documents.load(["doc"])).toEqual(Uint8Array.of(1));
});

test("ignores an earlier installation's Keychain token and respects native preference deletion", async () => {
  const { native, local, openNative } = fixture();
  await native.writeSession({ token: "prior-install" });
  local.set("partyListId", "a");
  const { preferences } = await openNative();
  expect(preferences.getItem("token")).toBeNull();
  expect((await native.readSession()).token).toBeUndefined();
  expect(preferences.getItem("partyListId")).toBe("a");
  await native.remove({ key: "preferences/partyListId/", range: false });
  expect((await openNative()).preferences.getItem("partyListId")).toBeNull();
  expect(local.has("partyListId")).toBe(false);
});

test("keeps offline edits and the new account after downgrade and re-upgrade", async () => {
  const { openNative, openWeb, native, local } = fixture(["partyListId"]);

  if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
  const mobile = await openNative();
  const first = new Repo({ network: [], storage: mobile.documents });
  const original = first.create({ expenses: ["initial"] });
  const id = original.documentId;
  mobile.preferences.setItem("token", "A");
  mobile.preferences.setItem("user", "Alice");
  mobile.preferences.setItem("partyListId", id);
  await mobile.flushPreferences();
  await first.flush();
  await first.shutdown();

  const web = await openWeb();
  const older = new Repo({ network: [], storage: web.documents });
  const doc = await older.find<{ expenses: string[] }>(id);
  doc.change((draft) => {
    draft.expenses.push("offline");
  });
  const next = older.create({ name: "new list" });
  web.preferences.setItem("token", "B");
  web.preferences.setItem("user", "Bob");
  web.preferences.setItem("partyListId", next.documentId);
  await older.flush();
  await older.shutdown();

  const current = await openNative();
  expect(current.preferences.getItem("partyListId")).toBe(next.documentId);
  expect(current.preferences.getItem("token")).toBe("B");
  expect(local.has("token")).toBe(false);
  const upgraded = new Repo({ network: [], storage: current.documents });
  expect((await upgraded.find(id)).doc()).toEqual({ expenses: ["initial", "offline"] });
  expect((await upgraded.find(next.documentId)).doc()).toEqual({ name: "new list" });
  await upgraded.shutdown();
  expect((await openNative()).preferences.getItem("token")).toBe("B");

  web.preferences.removeItem("user");
  web.preferences.removeItem("partyListId");
  const signedOut = await openNative();
  expect(signedOut.preferences.getItem("partyListId")).toBeNull();
  expect(signedOut.preferences.getItem("token")).toBeNull();
  expect((await native.readSession()).token).toBeUndefined();
});

test("preserves the previous SQLite snapshot on replication failure and repairs it on launch", async () => {
  const { openNative, openWeb, native, onError } = fixture();

  if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
  const mobile = await openNative();
  const repo = new Repo({ network: [], storage: mobile.documents });
  const doc = repo.create({ name: "before" });
  const id = doc.documentId;
  await repo.flush();
  const prefix = "documents/" + id + "/snapshot/";
  const snapshots = () => native.read({ key: prefix, range: true });
  const original = await snapshots();
  expect(original.entries).toHaveLength(1);
  const write = native.write;
  vi.spyOn(native, "write").mockImplementation((options) => {
    if (options.entries.some((row) => row.key.startsWith(prefix)))
      return Promise.reject(new Error("full"));

    return write(options);
  });
  doc.change((draft) => {
    draft.name = "after";
  });
  await repo.flush();
  await repo.shutdown();
  expect(onError).toHaveBeenCalledOnce();
  expect(await snapshots()).toEqual(original);
  const web = await openWeb();
  const rollback = new Repo({ network: [], storage: web.documents });
  expect((await rollback.find(id)).doc()).toEqual({ name: "after" });
  await rollback.shutdown();
  vi.mocked(native.write).mockRestore();
  const repaired = await openNative();
  expect((await snapshots()).entries).toHaveLength(1);
  expect(await snapshots()).not.toEqual(original);
  const reopened = new Repo({ network: [], storage: repaired.documents });
  expect((await reopened.find(id)).doc()).toEqual({ name: "after" });
  await reopened.shutdown();
});

test("repeated protected reads can fail without blocking offline access or erasing the session", async () => {
  const { native, openNative, onError, local } = fixture(["partyListId"]);

  if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
  local.set("token", "existing");
  const first = await openNative();
  const repo = new Repo({ network: [], storage: first.documents });
  const list = repo.create({ parties: ["saved"] });
  const id = list.documentId;
  first.preferences.setItem("partyListId", id);
  await first.flushPreferences();
  await repo.flush();
  await repo.shutdown();
  // A native reader has no WebView or account session to consult.
  vi.stubGlobal("indexedDB", new IDBFactory());
  local.clear();
  const read = vi.spyOn(native, "readSession").mockRejectedValue(new Error("secret details"));
  const write = vi.spyOn(native, "writeSession");

  const {
    entries: [active],
  } = await native.read({ key: "preferences/partyListId/", range: false });

  expect(atob(active.value)).toBe(id);
  expect(
    (await native.read({ key: "documents/" + id + "/snapshot/", range: true })).entries,
  ).toHaveLength(1);
  expect(read).not.toHaveBeenCalled();

  for (let i = 0; i < 2; ++i) {
    const mobile = await openNative();
    expect(mobile.preferences.getItem("token")).toBeNull();
    expect(mobile.isSessionUnavailable()).toBe(true);
    expect(mobile.preferences.getItem("partyListId")).toBe(id);
    const offline = new Repo({ network: [], storage: mobile.documents });
    expect((await offline.find(id)).doc()).toEqual({ parties: ["saved"] });
    await offline.shutdown();
  }

  expect(onError).toHaveBeenCalledTimes(2);
  expect(onError).toHaveBeenCalledWith(new Error("Protected session unavailable"));
  expect(write).not.toHaveBeenCalled();
  read.mockRestore();
  expect((await openNative()).preferences.getItem("token")).toBe("existing");
});

test("failed replacement snapshots leave a readable document in both stores", async () => {
  const { openNative, openWeb, native } = fixture();

  if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
  const mobile = await openNative();
  const repo = new Repo({ network: [], storage: mobile.documents });
  // Drive compaction explicitly so the failed save is observable outside Repo's
  // background save throttle.
  const editor = new Repo({ network: [] });
  const handle = editor.create({ name: "before" });
  const id = handle.documentId;
  await repo.storageSubsystem!.saveDoc(id, handle.doc());
  handle.change((draft) => {
    draft.name = "after";
  });

  const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("full", "QuotaExceededError");
  });

  await expect(repo.storageSubsystem!.saveDoc(id, handle.doc())).rejects.toThrow("full");
  put.mockRestore();
  await repo.shutdown();
  await editor.shutdown();

  for (const storage of [mobile.documents, (await openWeb()).documents]) {
    const reopened = new Repo({ network: [], storage });
    expect((await reopened.find(id)).doc()).toEqual({ name: "before" });
    await reopened.shutdown();
  }
});

test("failed protected deletion cannot revive a signed-out account on a later launch", async () => {
  const { local, native, openNative } = fixture();
  local.set("token", "A");
  local.set("user", "Alice");
  await openNative();
  local.delete("user");
  const clear = vi.spyOn(native, "writeSession").mockRejectedValue(new Error("locked"));
  const locked = await openNative();
  expect(locked.preferences.getItem("token")).toBeNull();
  expect(locked.isSessionUnavailable()).toBe(false);
  // Auth clears the remembered user after an explicit sign-out.
  locked.preferences.removeItem("user");
  expect((await openNative()).preferences.getItem("token")).toBeNull();
  clear.mockRestore();
  expect((await openNative()).preferences.getItem("token")).toBeNull();
  expect((await native.readSession()).token).toBeUndefined();
});

test("retries an interrupted WebView rebuild without pruning the remaining native documents", async () => {
  const { openNative, openWeb, native } = fixture();

  if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
  const mobile = await openNative();
  await mobile.documents.save(["a"], Uint8Array.of(1));
  await mobile.documents.save(["b"], Uint8Array.of(2));
  vi.stubGlobal("indexedDB", new IDBFactory());
  const read = native.read;
  vi.spyOn(native, "read").mockImplementation(async (options) => {
    if (options.key === "documents/b/") throw new Error("interrupted");

    return read(options);
  });
  await expect(openNative()).rejects.toThrow("interrupted");
  vi.mocked(native.read).mockRestore();
  const web = await openWeb();
  expect(await web.documents.load(["a"])).toEqual(Uint8Array.of(1));
  await web.documents.save(["c"], Uint8Array.of(3));
  const recovered = await openNative();
  expect(await recovered.documents.loadRange([])).toHaveLength(3);
  expect(await web.documents.load(["b"])).toEqual(Uint8Array.of(2));
});

test("restores mirrored profile and documents when the Android no-backup directory is empty", async () => {
  const { openNative, rows, local } = fixture(["partyListId"]);
  const initial = await openNative();
  const repo = new Repo({ network: [], storage: initial.documents });
  const list = repo.create({ name: "local only" });
  initial.preferences.setItem("partyListId", list.documentId);
  await initial.flushPreferences();
  await repo.flush();
  await initial.flushPreferences();
  await repo.shutdown();
  expect(rows.has("preferences/partyListId/")).toBe(true);
  rows.clear();
  const restored = await openNative();
  expect(restored.preferences.getItem("partyListId")).toBe(list.documentId);
  expect(local.get("partyListId")).toBe(list.documentId);
  expect(rows.has("preferences/partyListId/")).toBe(true);
  const reopened = new Repo({ network: [], storage: restored.documents });
  expect((await reopened.find(list.documentId)).doc()).toEqual({ name: "local only" });
  await reopened.shutdown();
});

test.each(["save", "remove", "removeRange"] as const)(
  "a late IndexedDB abort during %s rejects without blocking other documents",
  async (operation) => {
    const { openNative, openWeb, native } = fixture();
    const { documents } = await openNative();
    await documents.save(["a"], Uint8Array.of(1));
    const write = vi.spyOn(native, "write");
    const remove = vi.spyOn(native, "remove");
    const transaction = IDBDatabase.prototype.transaction;

    const spy = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementationOnce(function (
      this: IDBDatabase,
      ...args
    ) {
      const tx = transaction.apply(this, args);
      tx.addEventListener("success", () => tx.abort(), { capture: true, once: true });

      return tx;
    });

    try {
      const result =
        operation === "save"
          ? documents.save(["a"], Uint8Array.of(2))
          : documents[operation](["a"]);

      await expect(result).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      spy.mockRestore();
    }

    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(await (await openWeb()).documents.load(["a"])).toEqual(Uint8Array.of(1));
    await documents.save(["b"], Uint8Array.of(3));
    expect(await documents.load(["b"])).toEqual(Uint8Array.of(3));
  },
);

test("a failed SQLite read still opens the document and later edits replicate", async () => {
  const { openNative, native, onError } = fixture();
  const { documents } = await openNative();
  const repo = new Repo({ network: [], storage: documents });
  const list = repo.create({ name: "restored" });
  await repo.flush();
  await repo.shutdown();
  const read = native.read;

  const spy = vi.spyOn(native, "read").mockImplementation(async (options) => {
    if (options.key.endsWith("/snapshot/")) throw new Error("read failed");

    return read(options);
  });

  const reopened = new Repo({ network: [], storage: documents });
  const handle = await reopened.find<{ name: string }>(list.documentId);
  expect(handle.doc().name).toBe("restored");
  expect(onError).toHaveBeenCalledOnce();
  spy.mockRestore();
  const write = vi.spyOn(native, "write");
  handle.change((doc) => {
    doc.name = "updated";
  });
  await reopened.flush();
  expect(write).toHaveBeenCalled();
  await reopened.shutdown();
  await documents.save(["mutable"], Uint8Array.of(9));
  vi.spyOn(native, "read").mockRejectedValueOnce(new Error("read failed"));
  expect(await documents.load(["mutable"])).toEqual(Uint8Array.of(9));
  expect(onError).toHaveBeenCalledTimes(2);
});

test("repeated token headers never invalidate an already protected token", async () => {
  const { local, native, openNative } = fixture();
  local.set("token", "existing");
  const mobile = await openNative();
  const write = vi.spyOn(native, "writeSession").mockRejectedValueOnce(new Error("locked"));
  mobile.preferences.setItem("token", "existing");
  await mobile.flushPreferences();
  expect(write).not.toHaveBeenCalled();
  expect((await openNative()).preferences.getItem("token")).toBe("existing");
  mobile.preferences.setItem("token", "replacement");
  await expect(mobile.flushPreferences()).rejects.toThrow("locked");
  mobile.preferences.setItem("token", "replacement");
  mobile.preferences.setItem("token", "replacement");
  await mobile.flushPreferences();
  expect(write).toHaveBeenCalledTimes(2);
  expect((await openNative()).preferences.getItem("token")).toBe("replacement");
});

test("a failed local mirror cannot roll back a successful profile change", async () => {
  const { openNative, local, legacyPreferences } = fixture();
  local.set("partyListId", "a");
  const mobile = await openNative();
  vi.spyOn(legacyPreferences, "setItem").mockImplementationOnce(() => {
    throw new Error("full");
  });
  mobile.preferences.setItem("partyListId", "b");
  await mobile.flushPreferences();
  expect(local.get("partyListId")).toBe("a");
  expect((await openNative()).preferences.getItem("partyListId")).toBe("b");
  expect(local.get("partyListId")).toBe("b");
  local.set("partyListId", "c");
  expect((await openNative()).preferences.getItem("partyListId")).toBe("c");
});

test.each([true, false])(
  "a failed first snapshot keeps a recoverable list after purge=%s",
  async (purge) => {
    const { openNative, native, local } = fixture(["partyListId"]);

    if (process.env.TRIZUM_STORAGE_NATIVE) await useRustDatabase(native);
    const mobile = await openNative();
    const repo = new Repo({ network: [], storage: mobile.documents });
    const original = repo.create({ name: "before" });
    await repo.flush();
    mobile.preferences.setItem("partyListId", original.documentId);
    await mobile.flushPreferences();
    const write = native.write;

    const spy = vi.spyOn(native, "write").mockImplementation((options) => {
      if (options.entries.some((row) => row.key.includes("/snapshot/"))) throw new Error("failed");

      return write(options);
    });

    const replacement = repo.create({ name: "after" });
    mobile.preferences.setItem("partyListId", replacement.documentId);
    await repo.flush();
    await mobile.flushPreferences();
    await repo.shutdown();
    spy.mockRestore();

    if (purge) {
      vi.stubGlobal("indexedDB", new IDBFactory());
      local.clear();
    }

    const recovered = await openNative();
    const id = purge ? original.documentId : replacement.documentId;
    expect(recovered.preferences.getItem("partyListId")).toBe(id);
    const reader = new Repo({ network: [], storage: recovered.documents });
    expect((await reader.find(id)).doc()).toEqual({ name: purge ? "before" : "after" });
    await reader.shutdown();
  },
);

test("limits the encoded import size and sends oversized attachments individually", async () => {
  const { openWeb, openNative, native } = fixture();
  const { documents } = await openWeb();
  const sizes = [1, 1, 2, 4, 5, 1];

  for (const [i, size] of sizes.entries()) {
    await documents.save([String(i)], new Uint8Array(size * 1024 * 1024));
  }

  const write = native.write;
  const batches: number[] = [];
  const multiRecordSizes: number[] = [];
  native.write = (options) => {
    const { entries } = options;

    if (entries[0].key.startsWith("documents/")) {
      batches.push(entries.length);

      if (entries.length > 1)
        multiRecordSizes.push(entries.reduce((sum, entry) => sum + entry.value.length, 0));
    }

    return write(options);
  };

  await openNative();
  expect(batches).toEqual([2, 1, 1, 1, 1]);
  expect(Math.max(...multiRecordSizes)).toBeLessThanOrEqual(4 * 1024 * 1024);
});

test.each([true, false])(
  "a failed third profile mirror preserves the last native switch after waiting=%s",
  async (wait) => {
    const { openNative, local, legacyPreferences } = fixture(["partyListId"]);
    const mobile = await openNative();

    for (const id of ["a", "c"])
      await mobile.documents.save([id, "snapshot", "one"], Uint8Array.of(1));
    mobile.preferences.setItem("partyListId", "a");
    await mobile.flushPreferences();
    mobile.preferences.setItem("partyListId", "b");

    if (wait) await mobile.flushPreferences();
    vi.spyOn(legacyPreferences, "setItem").mockImplementationOnce(() => {
      throw new Error("full");
    });
    mobile.preferences.setItem("partyListId", "c");
    await mobile.flushPreferences();
    expect(local.get("partyListId")).toBe("b");
    expect((await openNative()).preferences.getItem("partyListId")).toBe("c");
    expect(local.get("partyListId")).toBe("c");
  },
);

test("a partially restored list stays selected across launches until its first snapshot", async () => {
  const { openNative, local, rows } = fixture(["partyListId"]);
  local.set("partyListId", "z");
  local.set("trizum.storage.mirrored:partyListId", JSON.stringify("z"));
  expect((await openNative()).preferences.getItem("partyListId")).toBe("z");
  const second = await openNative();
  expect(second.preferences.getItem("partyListId")).toBe("z");
  expect(rows.has("preferences/partyListId/")).toBe(false);
  await second.documents.save(["z", "snapshot", "one"], Uint8Array.of(1));
  await second.flushPreferences();
  local.clear();
  expect((await openNative()).preferences.getItem("partyListId")).toBe("z");
});
