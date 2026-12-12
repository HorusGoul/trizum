import { restoreSnapshot, timelineRefs, type PartyTimelineChunk } from "../../src/models/timeline";
import { once } from "node:events";
import { Hono } from "hono";
import { McpToolError } from "@trizum/mcp/index";
import { clone } from "@opentf/std";
import { createRequire } from "node:module";
import type { ChangeFn } from "@automerge/automerge";
import { Repo, generateAutomergeUrl, parseAutomergeUrl } from "@automerge/automerge-repo";
import { NodeWSServerAdapter } from "@automerge/automerge-repo-network-websocket";
import type * as WebSocketModule from "ws" with { "resolution-mode": "require" };
import type { WebSocketServer } from "ws" with { "resolution-mode": "require" };
import { beforeEach, afterEach, expect, it, vi } from "vite-plus/test";
import { AutomergeDocuments } from "../automergeDocuments";
import { WorkerPartyService } from "./partyService";
import type { LoadExpenseRates } from "./expenseService";
import { createExchangeRatesLoader } from "../exchangeRates";
import { createExchangeRatesRoute } from "../routes/exchange-rates";
import { getBundledExchangeRates } from "../../src/lib/exchangeRateTables";
import {
  calculateBalancesByParticipant,
  calculateExpenseHash,
  createExpenseId,
  type Expense,
} from "../../src/models/expense";
import type { Party, PartyExpenseChunk, PartyExpenseChunkBalances } from "../../src/models/party";

// SAFETY: Resolve the Node ws export used by the server adapter rather than the browser alias.
const WebSocket = createRequire(import.meta.url)("ws") as typeof WebSocketModule;
let sockets: WebSocketServer;
let server: Repo;
let syncUrl: string;
const opened: AutomergeDocuments[] = [];

beforeEach(async () => {
  sockets = new WebSocket.Server({ port: 0 });
  server = new Repo({
    network: [new NodeWSServerAdapter(sockets)],
    sharePolicy: async () => false,
  });
  await once(sockets, "listening");
  const address = sockets.address();

  if (!address || !(address instanceof Object)) throw new Error("Expected local TCP address");
  syncUrl = `ws://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((documents) => documents.close()));
  await server.shutdown();
  await new Promise<void>((resolve, reject) =>
    sockets.close((error) => (error ? reject(error) : resolve())),
  );
});

function documents() {
  const result = new AutomergeDocuments({
    env: { AUTOMERGE_WSS_URL: syncUrl },
    request: new Request("https://trizum.app"),
  });

  opened.push(result);

  return result;
}

function service(documentsInstance = documents()) {
  return new WorkerPartyService(documentsInstance, "https://trizum.app");
}

function balances(view: Awaited<ReturnType<WorkerPartyService["getParty"]>>) {
  return Object.fromEntries(view.participants.map((person) => [person.name, person.balance]));
}

/** Seed a normal multi-expense PWA chunk, not only the MCP's single-expense chunks. */
async function fixture(amounts = [1000, 2000]) {
  const docs = documents();
  const api = service(docs);

  const view = await api.createParty({
    name: "Weekend",
    description: "",
    symbol: "🏝️",
    currency: "EUR",
    participants: ["Alice", "Bob"],
  });

  const alice = view.participants.find((person) => person.name === "Alice")!.id;
  const bob = view.participants.find((person) => person.name === "Bob")!.id;
  // SAFETY: createParty returns the ID allocated by Repo.create.
  const partyId = view.partyId as Party["id"];
  const party = await docs.read<Party>(partyId);

  const chunk = await docs.create<PartyExpenseChunk>((id) => ({
    id,
    type: "expenseChunk",
    partyId,
    createdAt: new Date(),
    maxSize: 500,
    expenses: amounts.map((amount) => {
      const expense: Expense = {
        id: createExpenseId(id),
        name: "Dinner",
        paidAt: new Date("2026-11-06T20:00:00Z"),
        paidBy: { [alice]: amount },
        shares: { [alice]: { type: "divide", value: 1 }, [bob]: { type: "divide", value: 1 } },
        photos: [],
        __hash: "",
      };

      expense.__hash = calculateExpenseHash(expense);

      return expense;
    }),
  }));

  const summary = await docs.create<PartyExpenseChunkBalances>((id) => ({
    id,
    type: "expenseChunkBalances",
    partyId,
    balances: calculateBalancesByParticipant(chunk.expenses, party.participants),
  }));

  await docs.change<Party>(partyId, (doc) => {
    doc.chunkRefs.push({ chunkId: chunk.id, balancesId: summary.id, createdAt: chunk.createdAt });
  });

  return { api, docs, partyId, alice, bob, chunk, summary };
}

it.each([
  { currency: "USD", amount: "12.00", rate: 0.75, converted: "9.00", shares: [600, 600] },
  { currency: "JPY", amount: "300.00", rate: 0.01, converted: "3.00", shares: [15000, 15000] },
  { currency: "KWD", amount: "0.03", rate: 1.5, converted: "0.04", shares: [1, 2] },
])("creates and persists a $currency expense at a supplied rate", async (sample) => {
  const f = await fixture([]);

  const view = await f.api.addExpense({
    partyId: f.partyId,
    name: "Foreign dinner",
    amount: sample.amount,
    currency: sample.currency,
    exchangeRate: sample.rate,
    paidBy: f.alice,
    splitBetween: [f.alice, f.bob].toSorted().reverse(),
    paidAt: "2026-11-06T20:00:00Z",
  });

  const expenseId = view.expenses[0].id;
  const input = { partyId: f.partyId, expenseId };
  const fresh = service();
  const read = await fresh.getExpense(input);
  expect(view.currency).toBe("EUR");
  expect(read).toMatchObject({
    amount: sample.converted,
    currency: "EUR",
    originalAmount: { currency: sample.currency, amount: sample.amount },
    exchangeRate: sample.rate,
    paidBy: [{ participantId: f.alice, amount: sample.converted }],
  });
  expect(read.shares.map((share) => share.originalAmount).sort((a, b) => a! - b!)).toEqual(
    sample.shares,
  );
  const party = await documents().read<Party>(f.partyId);
  const saved = (await documents().read<PartyExpenseChunk>(party.chunkRefs[0].chunkId)).expenses[0];
  expect(saved.__hash).toBe(calculateExpenseHash(saved));
  expect(read.version).toBe(saved.__hash);
  const expectedBalances = calculateBalancesByParticipant([saved], party.participants);

  const balanceDocument = await documents().read<PartyExpenseChunkBalances>(
    party.chunkRefs[0].balancesId,
  );

  expect(balanceDocument.balances).toEqual(expectedBalances);

  await fresh.updateExpense({ ...input, version: read.version, name: "Dinner abroad" });
  const renamed = await service().getExpense(input);
  expect(renamed).toMatchObject({
    name: "Dinner abroad",
    amount: read.amount,
    originalAmount: read.originalAmount,
    exchangeRate: read.exchangeRate,
    shares: read.shares,
  });
  const removed = await service().deleteExpense({ ...input, version: renamed.version });
  expect(removed.expenses).toEqual([]);
  expect(balances(removed)).toEqual({ Alice: "0.00", Bob: "0.00" });
});

it("reuses the web rate cache and converts the quote in the correct direction", async () => {
  const f = await fixture([]);
  let cached: Response | undefined;
  const pending: Promise<unknown>[] = [];

  const cache = {
    match: vi.fn<Cache["match"]>(async () => cached?.clone()),
    put: vi.fn<Cache["put"]>(async (_key, value) => {
      cached = value.clone();
    }),
  };

  const fetchRates = vi.fn<typeof fetch>(async () =>
    Response.json([
      { base: "EUR", quote: "USD", rate: 2, date: getBundledExchangeRates("EUR").rates.USD!.date },
    ]),
  );

  const options = { fetchRates, getCache: () => cache };

  const context = {
    waitUntil: (task: Promise<unknown>) => {
      pending.push(task);
    },
    passThroughOnException() {},
    props: {},
  };

  const app = new Hono().route("/api/exchange-rates", createExchangeRatesRoute(options));

  const response = await app.request(
    "https://trizum.test/api/exchange-rates?base=EUR",
    {},
    {},
    context,
  );

  expect(response.status).toBe(200);
  await Promise.all(pending);
  const load = createExchangeRatesLoader(options);

  const api = new WorkerPartyService(f.docs, "https://trizum.test", async (base) => {
    const { table } = await load(base, "https://trizum.test/api/mcp", context.waitUntil);

    return table;
  });

  const view = await api.addExpense({
    partyId: f.partyId,
    name: "Dinner",
    amount: "12.00",
    currency: "USD",
    paidBy: f.alice,
    splitBetween: [f.alice, f.bob],
    paidAt: "2026-11-06T20:00:00Z",
  });

  const read = await service().getExpense({ partyId: f.partyId, expenseId: view.expenses[0].id });
  expect(read).toMatchObject({
    amount: "6.00",
    exchangeRate: 0.5,
    originalAmount: { amount: "12.00", currency: "USD" },
  });
  expect(balances(view)).toEqual({ Alice: "3.00", Bob: "-3.00" });
  expect(fetchRates).toHaveBeenCalledOnce();
  expect(cache.put).toHaveBeenCalledOnce();
  expect(cache.match.mock.calls.map(([key]) => new Request(key).url)).toEqual([
    "https://trizum.test/api/exchange-rates?base=EUR",
    "https://trizum.test/api/exchange-rates?base=EUR",
  ]);
});

it("keeps party-currency expenses unchanged and does not request exchange rates", async () => {
  const f = await fixture([]);

  const load = vi.fn<LoadExpenseRates>(async () => {
    throw new Error("Must not fetch");
  });

  const api = new WorkerPartyService(f.docs, "https://trizum.test", load);

  const view = await api.addExpense({
    partyId: f.partyId,
    name: "Dinner",
    amount: "10.00",
    currency: "EUR",
    paidBy: f.alice,
    splitBetween: [f.alice, f.bob],
    paidAt: "2026-11-06T20:00:00Z",
  });

  const read = await service().getExpense({ partyId: f.partyId, expenseId: view.expenses[0].id });
  expect(read).not.toHaveProperty("originalAmount");
  expect(read).not.toHaveProperty("exchangeRate");
  expect(read.shares.every((share) => !Object.hasOwn(share, "originalAmount"))).toBe(true);
  expect(balances(view)).toEqual({ Alice: "5.00", Bob: "-5.00" });
  expect(load).not.toHaveBeenCalled();
});

it.each(["missing", "wrong-base", "unavailable"])(
  "requires a user rate when reference rates are %s, and permits an explicit override",
  async (mode) => {
    const f = await fixture([]);

    const load = vi.fn<LoadExpenseRates>(async () => {
      if (mode === "unavailable") throw new Error("Provider failure");

      const base = mode === "wrong-base" ? "USD" : "EUR";

      return { base, rates: { [base]: { rate: 1, date: "2026-11-16" } } };
    });

    const api = new WorkerPartyService(f.docs, "https://trizum.test", load);

    const input = {
      partyId: f.partyId,
      name: "Dinner",
      amount: "12.00",
      currency: "XXX",
      paidBy: f.alice,
      splitBetween: [f.alice, f.bob],
      paidAt: "2026-11-06T20:00:00Z",
    };

    const create = vi.spyOn(f.docs, "create");
    await expect(api.addExpense(input)).rejects.toThrow("No reference exchange rate");
    expect(create).not.toHaveBeenCalled();
    const view = await api.addExpense({ ...input, exchangeRate: 0.5 });
    expect(view.expenses[0].amount).toBe("6.00");
    expect(load).toHaveBeenCalledOnce();
  },
);

it.each([
  { currency: "ZZZ", exchangeRate: 1 },
  { currency: "USD" },
  { currency: "EUR", exchangeRate: 2 },
  { exchangeRate: 2 },
  { currency: "USD", exchangeRate: 0 },
  { currency: "USD", exchangeRate: -1 },
  { currency: "USD", exchangeRate: Infinity },
  { currency: "USD", exchangeRate: Number.MAX_VALUE },
  { currency: "USD", exchangeRate: 0.00001 },
])("rejects an unsupported conversion before creating documents: %j", async (conversion) => {
  const f = await fixture([]);
  const create = vi.spyOn(f.docs, "create");
  const before = await f.api.getParty(f.partyId);
  await expect(
    f.api.addExpense({
      partyId: f.partyId,
      name: "Dinner",
      amount: "0.01",
      ...conversion,
      paidBy: f.alice,
      splitBetween: [f.alice, f.bob],
      paidAt: "2026-11-06T20:00:00Z",
    }),
  ).rejects.toBeInstanceOf(McpToolError);
  expect(create).not.toHaveBeenCalled();
  expect(await service().getParty(f.partyId)).toEqual(before);
});

async function foreignCurrencyFixture(exchangeRate?: number) {
  const f = await fixture([1000]);
  await f.docs.change<PartyExpenseChunk>(f.chunk.id, (doc) => {
    const expense = doc.expenses[0];
    expense.originalAmount = { amount: 800, currency: "USD" };

    if (exchangeRate !== undefined) expense.exchangeRate = exchangeRate;
    expense.shares[f.alice].originalAmount = 400;
    expense.shares[f.bob].originalAmount = 400;
    expense.__hash = calculateExpenseHash(expense);
  });

  return f;
}

it.each([undefined, 1.25])(
  "reads and preserves foreign-currency metadata through repeated edits with rate %s",
  async (exchangeRate) => {
    const f = await foreignCurrencyFixture(exchangeRate);
    const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
    const read = await f.api.getExpense(input);
    expect(read).toMatchObject({
      currency: "EUR",
      amount: "10.00",
      originalAmount: { currency: "USD", amount: "8.00" },
      shares: expect.arrayContaining([
        { participantId: f.alice, type: "divide", value: 1, originalAmount: 400 },
        { participantId: f.bob, type: "divide", value: 1, originalAmount: 400 },
      ]),
    });

    expect(read.exchangeRate).toBe(exchangeRate);
    expect(Object.hasOwn(read, "exchangeRate")).toBe(exchangeRate !== undefined);

    await f.api.updateExpense({ ...input, version: read.version, name: "Lunch" });
    const renamed = await service().getExpense(input);
    await service().updateExpense({
      ...input,
      version: renamed.version,
      paidAt: "2026-11-08T12:00:00Z",
    });
    const fresh = documents();
    const updated = await service(fresh).getExpense(input);
    const persisted = (await fresh.read<PartyExpenseChunk>(f.chunk.id)).expenses[0];
    expect(updated).toMatchObject({
      name: "Lunch",
      paidAt: "2026-11-08T12:00:00.000Z",
      amount: read.amount,
      originalAmount: { currency: "USD", amount: "8.00" },
      shares: read.shares,
    });
    expect(persisted.originalAmount).toEqual({ currency: "USD", amount: 800 });
    expect(persisted.exchangeRate).toBe(exchangeRate);
    expect(persisted.__hash).toBe(calculateExpenseHash(persisted));
    expect(updated.version).toBe(persisted.__hash);
    expect(balances(await service().getParty(f.partyId))).toEqual({ Alice: "5.00", Bob: "-5.00" });
  },
);

it.each(["amount", "paidBy", "splitBetween"] as const)(
  "refuses foreign-currency %s edits without changing the saved expense",
  async (field) => {
    const f = await foreignCurrencyFixture(1.25);
    const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
    const read = await f.api.getExpense(input);
    const changes = { amount: "12.00", paidBy: f.bob, splitBetween: [f.bob] };
    await expect(
      f.api.updateExpense({
        ...input,
        version: read.version,
        name: "Must not be saved",
        [field]: changes[field],
      }),
    ).rejects.toThrow("foreign-currency");
    expect(await service().getExpense(input)).toEqual(read);

    const removed = await service().deleteExpense({ ...input, version: read.version });
    expect(removed.expenses).toEqual([]);
    expect(balances(removed)).toEqual({ Alice: "0.00", Bob: "0.00" });
  },
);

it("edits metadata without changing custom splits or attachments and rejects stale versions", async () => {
  const f = await fixture([1000]);
  const photo = parseAutomergeUrl(generateAutomergeUrl()).documentId;
  await f.docs.change<PartyExpenseChunk>(f.chunk.id, (doc) => {
    const expense = doc.expenses[0];
    expense.photos = [photo];
    expense.paidBy = { [f.alice]: 600, [f.bob]: 400 };
    expense.shares[f.alice] = { type: "exact", value: 200 };
    expense.__hash = calculateExpenseHash(expense);
    expense.__editCopy = clone(expense);
    expense.__editCopyLastUpdatedAt = new Date();
  });
  const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
  const read = await f.api.getExpense(input);
  await f.api.updateExpense({
    ...input,
    version: read.version,
    name: "Lunch",
    paidAt: "2026-11-07T12:00:00Z",
  });
  const updated = await f.api.getExpense(input);
  expect(updated).toMatchObject({
    name: "Lunch",
    paidAt: "2026-11-07T12:00:00.000Z",
    amount: "10.00",
    paidBy: read.paidBy,
    shares: read.shares,
  });
  expect(updated.version).not.toBe(read.version);
  const persisted = await f.docs.read<PartyExpenseChunk>(f.chunk.id);
  expect(persisted.expenses[0].photos).toEqual([photo]);
  expect(persisted.expenses[0]).not.toHaveProperty("__editCopy");
  expect(persisted.expenses[0].__hash).toBe(updated.version);
  await expect(
    service().updateExpense({
      ...input,
      version: read.version,
      amount: "12.00",
    }),
  ).rejects.toThrow("changed since");
  await expect(service().deleteExpense({ ...input, version: read.version })).rejects.toThrow(
    "changed since",
  );
});

it("updates financial fields and deletes the final expense with correct shared balances", async () => {
  const f = await fixture();
  const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
  let read = await f.api.getExpense(input);

  const updated = await f.api.updateExpense({
    ...input,
    version: read.version,
    amount: "12.00",
  });

  expect(balances(updated)).toEqual({ Alice: "16.00", Bob: "-16.00" });
  read = await f.api.getExpense(input);
  await f.api.deleteExpense({ ...input, version: read.version });
  expect(balances(await service().getParty(f.partyId))).toEqual({ Alice: "10.00", Bob: "-10.00" });
  const other = { partyId: f.partyId, expenseId: f.chunk.expenses[1].id };
  const last = await f.api.getExpense(other);

  const empty = await f.api.deleteExpense({
    ...other,
    version: last.version,
  });

  expect(empty.expenses).toHaveLength(0);
  expect(balances(empty)).toEqual({ Alice: "0.00", Bob: "0.00" });
  const persisted = (await server.find<PartyExpenseChunkBalances>(f.summary.id)).doc();
  expect(persisted.balances[f.alice].stats.balance).toBe(0);
});

it("requires explicit custom-split conversion, rejects transfers, and scopes expense IDs to a party", async () => {
  const f = await fixture([1000]);
  const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
  await f.docs.change<PartyExpenseChunk>(f.chunk.id, (doc) => {
    doc.expenses[0].shares[f.alice] = { type: "exact", value: 200 };
  });
  const read = await f.api.getExpense(input);
  await expect(
    f.api.updateExpense({
      ...input,
      version: read.version,
      amount: "12.00",
    }),
  ).rejects.toThrow("custom split");

  const converted = await f.api.updateExpense({
    ...input,
    version: read.version,
    amount: "12.00",
    paidBy: f.bob,
    splitBetween: [f.alice, f.bob],
  });

  expect(balances(converted)).toEqual({ Alice: "-6.00", Bob: "6.00" });
  const currentVersion = (await f.api.getExpense(input)).version;
  await expect(
    f.api.updateExpense({
      ...input,
      version: currentVersion,
      paidBy: "constructor",
    }),
  ).rejects.toThrow("participant IDs");
  await expect(
    f.api.updateExpense({
      ...input,
      version: currentVersion,
      splitBetween: ["__proto__"],
    }),
  ).rejects.toThrow("participant IDs");
  const unrelated = await fixture([200]);
  await expect(
    f.api.getExpense({ ...input, expenseId: unrelated.chunk.expenses[0].id }),
  ).rejects.toThrow("does not belong");
  await expect(f.api.getExpense({ ...input, expenseId: `missing:${f.chunk.id}` })).rejects.toThrow(
    "not found",
  );
  await f.docs.change<PartyExpenseChunk>(f.chunk.id, (doc) => {
    doc.expenses[0].isTransfer = true;
  });
  const legacyTransfer = await f.api.getExpense(input);
  expect(legacyTransfer.isTransfer).toBe(true);
  expect(legacyTransfer).not.toHaveProperty("transferKind");
  await expect(
    f.api.updateExpense({
      ...input,
      version: legacyTransfer.version,
      name: "Legacy transfer",
    }),
  ).rejects.toThrow("transfers");
  await expect(f.api.deleteExpense({ ...input, version: legacyTransfer.version })).rejects.toThrow(
    "transfers",
  );

  await f.docs.change<PartyExpenseChunk>(f.chunk.id, (doc) => {
    doc.expenses[0].transferKind = "settlement";
  });
  const transfer = await f.api.getExpense(input);
  expect(transfer.isTransfer).toBe(true);
  expect(transfer.transferKind).toBe("settlement");
  expect(transfer.version).not.toBe(legacyTransfer.version);
  await expect(
    f.api.updateExpense({
      ...input,
      version: transfer.version,
      name: "Transfer",
    }),
  ).rejects.toThrow("transfers");
  await expect(f.api.deleteExpense({ ...input, version: transfer.version })).rejects.toThrow(
    "transfers",
  );
});

it.each([undefined, {}, { paypal: "test-paypal", "bank-transfer": "test-account" }])(
  "updates party details and archives/restores people while preserving profile fields including payment methods %j",
  async (paymentMethods) => {
    const f = await fixture([1000]);
    await f.docs.change<Party>(f.partyId, (doc) => {
      doc.participants[f.bob].phone = "test-contact";

      if (paymentMethods !== undefined) doc.participants[f.bob].paymentMethods = paymentMethods;
    });

    await expect(
      f.api.updateParticipant({
        partyId: f.partyId,
        participantId: "constructor",
        name: "Other",
      }),
    ).rejects.toThrow("participant ID");

    const updated = await f.api.updateParty({
      partyId: f.partyId,
      name: "Trip",
      description: "Shared trip",
      symbol: "",
    });

    expect(updated).toMatchObject({
      name: "Trip",
      description: "Shared trip",
      symbol: "",
      currency: "EUR",
    });

    const archived = await f.api.updateParticipant({
      partyId: f.partyId,
      participantId: f.bob,
      name: "Robert",
      archived: true,
    });

    expect(archived.participants.find((person) => person.id === f.bob)).toMatchObject({
      name: "Robert",
      archived: true,
      balance: "-5.00",
    });
    expect((await f.docs.read<Party>(f.partyId)).participants[f.bob].phone).toBe("test-contact");
    await expect(
      f.api.updateParticipant({
        partyId: f.partyId,
        participantId: f.alice,
        archived: true,
      }),
    ).rejects.toThrow("at least one");
    await expect(
      f.api.updateParticipant({
        partyId: f.partyId,
        participantId: f.bob,
        name: "alice",
      }),
    ).rejects.toThrow("already exists");
    await f.api.updateParticipant({
      partyId: f.partyId,
      participantId: f.bob,
      archived: false,
    });
    const freshDocs = documents();
    const fresh = await service(freshDocs).getParty(f.partyId);
    expect((await freshDocs.read<Party>(f.partyId)).participants[f.bob].paymentMethods).toEqual(
      paymentMethods,
    );
    expect(fresh.participants.find((person) => person.id === f.bob)).toMatchObject({
      archived: false,
      balance: "-5.00",
    });
    expect(fresh.expenses).toHaveLength(1);
  },
);

it.each(["update", "delete"] as const)(
  "reconciles a delayed %s projection after another writer edits the same chunk",
  async (operation) => {
    const f = await fixture();
    const firstDocs = documents();
    const secondDocs = documents();
    const firstApi = service(firstDocs);
    const secondApi = service(secondDocs);

    const first = await firstApi.getExpense({
      partyId: f.partyId,
      expenseId: f.chunk.expenses[0].id,
    });

    const second = await secondApi.getExpense({
      partyId: f.partyId,
      expenseId: f.chunk.expenses[1].id,
    });

    let release!: () => void;

    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });

    let reached!: () => void;

    const publishing = new Promise<void>((resolve) => {
      reached = resolve;
    });

    let intercepted = false;
    const fork = firstDocs.fork.bind(firstDocs);
    vi.spyOn(firstDocs, "fork").mockImplementation(() => {
      const fresh = fork();

      if (!intercepted) {
        intercepted = true;
        const find = fresh.find.bind(fresh);
        vi.spyOn(fresh, "find").mockImplementation(async <T>(id: Party["id"]) => {
          const handle = await find<T>(id);

          return {
            doc: handle.doc,
            change: async (fn: ChangeFn<T>) => {
              if (id === f.summary.id) {
                reached();
                await delayed;
              }

              return handle.change(fn);
            },
          };
        });
      }

      return fresh;
    });

    const firstInput = {
      partyId: f.partyId,
      expenseId: first.expenseId,
      version: first.version,
    };

    const writing =
      operation === "update"
        ? firstApi.updateExpense({ ...firstInput, amount: "12.00" })
        : firstApi.deleteExpense(firstInput);

    try {
      await publishing;
      await secondApi.updateExpense({
        partyId: f.partyId,
        expenseId: second.expenseId,
        version: second.version,
        amount: "24.00",
      });
    } finally {
      release();
      await writing;
    }

    const expected = operation === "update" ? "18.00" : "12.00";
    const fresh = await service().getParty(f.partyId);
    expect(fresh.participants.find((person) => person.id === f.alice)?.balance).toBe(expected);
    const persisted = (await server.find<PartyExpenseChunkBalances>(f.summary.id)).doc();
    expect(persisted.balances[f.alice].stats.balance).toBe(operation === "update" ? 1800 : 1200);
  },
);

it("merges overlapping edits to separate expense fields and reconciles their content hash", async () => {
  const f = await fixture([1000]);
  const first = service();
  const second = service();
  const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
  const version = (await first.getExpense(input)).version;
  await second.getExpense(input);

  const results = await Promise.allSettled([
    first.updateExpense({ ...input, version, name: "Lunch" }),
    second.updateExpense({ ...input, version, amount: "12.00" }),
  ]);

  expect(results.some((result) => result.status === "fulfilled")).toBe(true);

  const failures = results
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);

  expect(
    failures.every((error) => error instanceof McpToolError && /changed since/.test(error.message)),
  ).toBe(true);
  const fresh = service();
  const expense = await fresh.getExpense(input);
  // A writer that observed the other's newer version may reject its stale edit.
  // Whichever changes are accepted must leave the shared projection and hash consistent.
  const persisted = (await server.find<PartyExpenseChunk>(f.chunk.id)).doc().expenses[0];
  expect(persisted.__hash).toBe(calculateExpenseHash(persisted));
  expect(expense.version).toBe(persisted.__hash);
  const summary = (await server.find<PartyExpenseChunkBalances>(f.summary.id)).doc();
  const party = (await server.find<Party>(f.partyId)).doc();
  expect(summary.balances).toEqual(calculateBalancesByParticipant([persisted], party.participants));
});

it("bounds reconciliation when another writer keeps replacing the balance projection", async () => {
  const f = await fixture([1000]);
  const doc = documents();
  const api = service(doc);
  const input = { partyId: f.partyId, expenseId: f.chunk.expenses[0].id };
  const version = (await api.getExpense(input)).version;
  const fork = doc.fork.bind(doc);
  const projectionWrites = vi.fn<() => void>();
  vi.spyOn(doc, "fork").mockImplementation(() => {
    const fresh = fork();
    const find = fresh.find.bind(fresh);
    vi.spyOn(fresh, "find").mockImplementation(async <T>(id: Party["id"]) => {
      const handle = await find<T>(id);

      return {
        doc: handle.doc,
        change: async (fn: ChangeFn<T>) => {
          const result = await handle.change(fn);

          if (id === f.summary.id) {
            projectionWrites();
            const stored = await server.find<PartyExpenseChunkBalances>(f.summary.id);
            stored.change((state) => {
              state.balances = {};
            });
          }

          return result;
        },
      };
    });

    return fresh;
  });
  await expect(api.updateExpense({ ...input, version, amount: "12.00" })).rejects.toThrow(
    "change reached trizum",
  );
  expect(projectionWrites).toHaveBeenCalledTimes(4);
  const party = await server.find<Party>(f.partyId);
  const history = await server.find<PartyTimelineChunk>(timelineRefs(party.doc())[0].chunkId);
  expect(history.doc().entries[0]).toMatchObject({
    type: "expense.updated",
    expenseId: input.expenseId,
    changes: { paidBy: { before: { [f.alice]: 1000 }, after: { [f.alice]: 1200 } } },
  });
  const expense = await service().getExpense(input);
  expect(expense.amount).toBe("12.00");
});

it("reads and updates an expense outside the recent twenty when its ID is known", async () => {
  const f = await fixture(Array.from({ length: 25 }, () => 100));
  const recent = await f.api.getParty(f.partyId);
  const shown = new Set(recent.expenses.map((expense) => expense.id));
  const older = f.chunk.expenses.find((expense) => !shown.has(expense.id))!;
  const input = { partyId: f.partyId, expenseId: older.id };
  const read = await f.api.getExpense(input);
  await f.api.updateExpense({
    ...input,
    version: read.version,
    name: "Older lunch",
  });
  expect(await service().getExpense(input)).toMatchObject({ name: "Older lunch", amount: "1.00" });
});

it("keeps exact cents at the MCP input limit using the shared money conversion", async () => {
  const f = await fixture([1000]);

  const result = await f.api.addExpense({
    partyId: f.partyId,
    name: "Large expense",
    amount: "9999999999.99",
    paidBy: f.alice,
    // Keep this conversion check independent of tied remainder allocation in shared splits.
    splitBetween: [f.bob],
    paidAt: "2026-11-06T20:00:00Z",
  });

  expect(result.expenses.find((expense) => expense.name === "Large expense")?.amount).toBe(
    "9999999999.99",
  );
  expect(balances(result)).toEqual({ Alice: "10000000004.99", Bob: "-10000000004.99" });
});

it("discards Bob's unsaved draft without crediting him for an MCP rename", async () => {
  const { docs, api, partyId, chunk, bob } = await fixture([1000]);
  const expense = chunk.expenses[0];
  await docs.change<PartyExpenseChunk>(chunk.id, (doc) => {
    const current = doc.expenses[0];
    current.__editCopy = { ...clone(expense), name: "Bob's draft" };
    current.__editCopyLastUpdatedAt = new Date();
    current.__editCopyContributors = { [bob]: true };
  });
  await api.updateExpense({
    partyId,
    expenseId: expense.id,
    version: calculateExpenseHash(expense),
    name: "Lunch",
  });
  const saved = (await server.find<PartyExpenseChunk>(chunk.id)).doc().expenses[0];
  expect(saved.name).toBe("Lunch");
  expect(saved).not.toHaveProperty("__editCopy");
  expect(saved).not.toHaveProperty("__editCopyLastUpdatedAt");
  expect(saved).not.toHaveProperty("__editCopyContributors");
  const party = await server.find<Party>(partyId);
  const history = await server.find<PartyTimelineChunk>(timelineRefs(party.doc())[0].chunkId);
  expect(history.doc().entries[0]).toMatchObject({ type: "expense.updated", name: "Lunch" });
  expect(history.doc().entries[0]).not.toHaveProperty("coActorIds");
});

it("reconciles a committed amount change even when timeline lookup fails", async () => {
  const { docs, api, partyId, chunk } = await fixture([1000]);
  await api.updateParty({ partyId, name: "Trip" });
  const expense = chunk.expenses[0];
  vi.spyOn(docs, "find").mockRejectedValueOnce(new Error("Timeline unavailable"));
  await expect(
    api.updateExpense({
      partyId,
      expenseId: expense.id,
      version: calculateExpenseHash(expense),
      amount: "20.00",
    }),
  ).rejects.toThrow("Timeline unavailable");
  const view = await service().getParty(partyId);
  expect(view.expenses[0].amount).toBe("20.00");
  expect(balances(view)).toEqual({ Alice: "10.00", Bob: "-10.00" });
});

it("retracts a deletion when the expense changes during timeline lookup", async () => {
  const { docs, api, partyId, chunk } = await fixture([1000]);
  await api.updateParty({ partyId, name: "Trip" });
  const party = await server.find<Party>(partyId);
  const history = await server.find<PartyTimelineChunk>(timelineRefs(party.doc())[0].chunkId);
  const find = docs.find.bind(docs);
  vi.spyOn(docs, "find").mockImplementation(async <T>(id: Party["id"]) => {
    if (id === history.documentId) {
      await docs.change<PartyExpenseChunk>(chunk.id, (doc) => {
        doc.expenses[0].name = "Edited";
      });
    }

    return find<T>(id);
  });
  const expense = chunk.expenses[0];
  await expect(
    api.deleteExpense({
      partyId,
      expenseId: expense.id,
      version: calculateExpenseHash(expense),
    }),
  ).rejects.toThrow("changed since");
  expect((await server.find<PartyExpenseChunk>(chunk.id)).doc().expenses[0].name).toBe("Edited");
  expect(history.doc().entries.map((entry) => entry.type)).toEqual(["party.updated"]);
});

it("records anonymous MCP mutations and lets the PWA restore the deleted expense", async () => {
  const { api, partyId, alice, bob } = await fixture([]);
  await api.addParticipants({ partyId, participants: ["Carol"] });
  await api.updateParticipant({ partyId, participantId: bob, name: "Rob", archived: true });
  await api.updateParticipant({ partyId, participantId: bob, archived: false });
  await api.updateParty({ partyId, name: "Trip" });

  const view = await api.addExpense({
    partyId,
    name: "Dinner",
    paidBy: alice,
    splitBetween: [alice, bob],
    amount: "10.00",
    paidAt: "2026-11-06T20:00:00Z",
  });

  const expenseId = view.expenses[0].id;
  const input = { partyId, expenseId };
  const initial = await api.getExpense(input);
  await api.updateExpense({ ...input, version: initial.version, amount: "15.00" });
  const edited = await api.getExpense(input);
  const party = await server.find<Party>(partyId);
  const history = await server.find<PartyTimelineChunk>(timelineRefs(party.doc())[0].chunkId);
  const chunk = await server.find<PartyExpenseChunk>(party.doc().chunkRefs[0].chunkId);
  let eventAtRemoval;
  chunk.on("change", () => {
    if (!chunk.doc().expenses.length) eventAtRemoval = history.doc().entries[0];
  });
  await api.deleteExpense({ ...input, version: edited.version });
  expect(eventAtRemoval).toMatchObject({
    type: "expense.deleted",
    snapshot: { id: expenseId, paidBy: { [alice]: 1500 } },
  });
  expect(chunk.doc().expenses).toEqual([]);
  const entries = history.doc().entries;
  expect(entries.every((entry) => !("actorId" in entry))).toBe(true);
  expect(entries).toMatchObject([
    { type: "expense.deleted", expenseId },
    {
      type: "expense.updated",
      changes: { paidBy: { before: { [alice]: 1000 }, after: { [alice]: 1500 } } },
    },
    { type: "expense.created", totalAmount: 1000 },
    { type: "party.updated", changes: { name: { before: "Weekend", after: "Trip" } } },
    { type: "participant.unarchived", participantId: bob },
    { type: "participant.archived", participantId: bob },
    { type: "participant.renamed", name: "Rob", previousName: "Bob" },
    { type: "participant.added", name: "Carol" },
  ]);
  const deletion = entries[0];

  if (deletion.type !== "expense.deleted") throw new Error("Missing deletion");

  expect(restoreSnapshot(chunk, deletion.snapshot)).toBe(true);
  expect(chunk.doc().expenses).toMatchObject([
    {
      id: expenseId,
      paidBy: { [alice]: 1500 },
      shares: { [alice]: { value: 1 }, [bob]: { value: 1 } },
    },
  ]);
  expect((await service().getExpense(input)).amount).toBe("15.00");
});
