// @vitest-environment jsdom

import { Repo } from "@automerge/automerge-repo";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { assert, expect, it, vi } from "vite-plus/test";
import { RepoContext } from "#src/lib/automerge/RepoContext.ts";
import {
  documentCache,
  handleCache,
  multipleDocumentCache,
} from "#src/lib/automerge/suspense-hooks.ts";
import { calculateBalancesByParticipant } from "#src/models/expense.ts";
import type { Party, PartyExpenseChunkBalances } from "#src/models/party.ts";
import { usePartyBalances } from "./usePartyBalances.ts";
import { usePartyListBalance } from "./usePartyListBalance.ts";

it("recovers a missing Home summary and opens Balances in the same session", async ({
  onTestFinished,
}) => {
  const local = new Repo({ network: [] });
  const peer = new Repo({ network: [] });
  const container = document.createElement("div");
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    multipleDocumentCache.evictAll();
    documentCache.evictAll();
    handleCache.evictAll();
    vi.unstubAllGlobals();
    await Promise.all([local.shutdown(), peer.shutdown()]);
  });

  const participants = {
    alex: { id: "alex", name: "Alex" },
    blair: { id: "blair", name: "Blair" },
  };

  const party = local.create<Omit<Party, "id">>({
    type: "party",
    name: "Trip",
    description: "",
    currency: "EUR",
    participants,
    chunkRefs: [],
  });

  const balances = calculateBalancesByParticipant(
    [
      {
        id: "groceries",
        name: "Groceries",
        paidAt: new Date(),
        paidBy: { alex: 6000 },
        shares: { alex: { type: "divide", value: 1 }, blair: { type: "divide", value: 1 } },
        photos: [],
        __hash: "",
      },
    ],
    participants,
  );

  const first = local.create({ type: "expenseChunkBalances", partyId: party.documentId, balances });
  const remote = peer.create({ type: "expenseChunkBalances", partyId: party.documentId, balances });
  const summary = await peer.export(remote.documentId);
  assert(summary);
  const handle = await local.find<Party>(party.documentId);
  handle.change((doc) => {
    doc.id = party.documentId;

    for (const balancesId of [first.documentId, remote.documentId]) {
      doc.chunkRefs.push({ chunkId: peer.create().documentId, balancesId, createdAt: new Date() });
    }
  });
  const missing = await local.find(remote.documentId, { allowableStates: ["unavailable"] });
  expect(missing.isUnavailable()).toBe(true);

  function Home() {
    return <span>{usePartyListBalance(handle.doc(), "blair") ?? "unknown"}</span>;
  }

  function Balances() {
    const totals = usePartyBalances(party.documentId);

    return <span>{totals.blair?.stats.balance}</span>;
  }

  function render(open: boolean) {
    return act(async () =>
      root.render(
        <RepoContext value={local}>
          <Home />
          {open && (
            <Suspense>
              <Balances />
            </Suspense>
          )}
        </RepoContext>,
      ),
    );
  }

  // Home has already loaded the party itself before the row can request summaries.
  await documentCache.readAsync(local, party.documentId);
  await render(false);
  expect(container.textContent).toBe("unknown");
  await act(async () => {
    local.import(summary, { docId: remote.documentId });
  });
  expect(container.textContent).toBe("-6000");

  const received = await local.find<PartyExpenseChunkBalances>(remote.documentId);
  await act(async () => {
    received.change((doc) => {
      doc.balances = calculateBalancesByParticipant([], participants);
    });
  });
  expect(container.textContent).toBe("-3000");

  await render(true);
  expect(Array.from(container.children, (node) => node.textContent)).toEqual(["-3000", "-3000"]);
});
