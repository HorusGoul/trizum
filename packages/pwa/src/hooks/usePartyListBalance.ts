import { useEffect, useState } from "react";
import type { DocHandleChangePayload } from "@automerge/automerge-repo/slim";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import type { Party, PartyExpenseChunkBalances, ParticipantId } from "#src/models/party.ts";

// An optional preview must not cache a failed lookup for the required Balances screen.
// Keep listening to unavailable handles so a late sync can fill in the row.
export function usePartyListBalance(party: Party, participantId: ParticipantId) {
  const repo = useRepo();

  const [result, setResult] = useState<{
    party: Party;
    participantId: ParticipantId;
    balance: number;
  }>();

  useEffect(() => {
    let disposed = false;
    const amounts = new Map<string, number>();
    const subscriptions: (() => void)[] = [];

    async function subscribe(balancesId: PartyExpenseChunkBalances["id"]) {
      // The repo can share an in-flight lookup with Balances. Only cancel our subscription.
      const handle = await repo
        .find<PartyExpenseChunkBalances>(balancesId, { allowableStates: ["ready", "unavailable"] })
        .catch(() => undefined);

      if (disposed || !handle) return;

      function update(doc?: PartyExpenseChunkBalances) {
        const entry = doc?.balances?.[participantId];
        // An older summary may predate this participant.
        const amount = entry ? entry.stats?.balance : 0;

        if (doc?.partyId === party.id && doc.balances && Number.isSafeInteger(amount)) {
          amounts.set(balancesId, amount);
        } else {
          amounts.delete(balancesId);
        }

        if (amounts.size < party.chunkRefs.length) {
          setResult(undefined);

          return;
        }

        let balance = 0;

        for (const value of amounts.values()) balance += value;
        setResult(Number.isSafeInteger(balance) ? { party, participantId, balance } : undefined);
      }

      function onChange({ doc }: DocHandleChangePayload<PartyExpenseChunkBalances>) {
        update(doc);
      }

      function onDelete() {
        update();
      }

      handle.on("change", onChange);
      handle.on("delete", onDelete);
      subscriptions.push(() => {
        handle.off("change", onChange);
        handle.off("delete", onDelete);
      });

      if (handle.isReady()) update(handle.doc());
    }

    for (const { balancesId } of party.chunkRefs) {
      void subscribe(balancesId);
    }

    return () => {
      disposed = true;

      for (const unsubscribe of subscriptions) unsubscribe();
    };
  }, [repo, party, participantId]);

  return result?.party === party && result.participantId === participantId ? result.balance : null;
}
