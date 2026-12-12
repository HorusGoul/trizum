import { Trans } from "@lingui/react/macro";
import { useEligibleDebtTransferParties } from "#src/hooks/useEligibleDebtTransferParties.ts";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { usePartyBalances } from "#src/hooks/usePartyBalances.ts";
import { useCurrentParty } from "#src/hooks/useParty.js";
import { useScrollRestoration } from "#src/hooks/useScrollRestoration.ts";
import { simplifyBalanceTransactions } from "#src/models/expense.js";
import type { BalancesSortedBy } from "#src/models/party.js";
import { Icon } from "@trizum/ui/Icon";
import { BalanceActionItem } from "./BalanceActionItem.js";
import { BalanceItem } from "./BalanceItem.js";
import { PullToRefresh } from "@trizum/ui/PullToRefresh";

export function Balances({
  panelRef,
  sortedBy,
  onRefresh,
}: {
  panelRef: React.RefObject<HTMLDivElement | null>;
  sortedBy: BalancesSortedBy;
  onRefresh: () => Promise<void>;
}) {
  const { party } = useCurrentParty();
  const { viewingParticipant: participant, isViewingAsOther } = useViewingParticipant();
  const name = participant.name;
  const balances = usePartyBalances(party.id);

  useScrollRestoration({
    cacheKey: `party-${party.id}-balances`,
    scrollElementRef: panelRef,
  });

  const sortedBalancesByParticipant = [];

  for (const balance of Object.values(balances)) {
    if (balance.stats.balance !== 0) {
      sortedBalancesByParticipant.push({
        ...balance,
        participant: party.participants[balance.participantId],
      });
    }
  }

  sortedBalancesByParticipant.sort((a, b) => {
    switch (sortedBy) {
      case "name":
        return a.participant.name.localeCompare(b.participant.name);
      case "balance-ascending":
        return a.stats.balance - b.stats.balance;
      case "balance-descending":
        return b.stats.balance - a.stats.balance;
    }
  });

  const hasSortedBalances = sortedBalancesByParticipant.length > 0;
  const simplifiedTransactions = simplifyBalanceTransactions(balances);
  const userOwesMap = [];
  const owedToUserMap = [];
  const allOtherDiffs = [];

  for (const tx of simplifiedTransactions) {
    if (tx.fromId === participant.id) {
      userOwesMap.push({
        participantId: tx.toId,
        amount: tx.amount,
      });
      continue;
    }

    if (tx.toId === participant.id) {
      owedToUserMap.push({
        participantId: tx.fromId,
        amount: tx.amount,
      });
      continue;
    }

    allOtherDiffs.push({
      fromId: tx.fromId,
      toId: tx.toId,
      amount: tx.amount,
    });
  }

  const isFullyBalanced = userOwesMap.length === 0 && owedToUserMap.length === 0;
  const eligibleTransferParties = useEligibleDebtTransferParties();
  const canTransferDebt = eligibleTransferParties.length > 0;

  return (
    <PullToRefresh scrollElementRef={panelRef} refreshAction={onRefresh}>
      {hasSortedBalances ? (
        <>
          <div className="h-8 shrink-0" />

          <div className="container flex flex-col gap-4 px-4">
            {sortedBalancesByParticipant.map(({ participant, stats, visualRatio }) => (
              <BalanceItem
                key={participant.id}
                participant={participant}
                stats={stats}
                visualRatio={visualRatio}
              />
            ))}
          </div>
          <div className="h-8 shrink-0" />
        </>
      ) : (
        <div className="h-5 shrink-0" />
      )}

      {isFullyBalanced ? null : (
        <div className="container mt-4 mb-4 flex flex-col gap-4 px-4">
          <h2 className="px-2 text-xl font-semibold">
            {isViewingAsOther ? (
              <Trans>How should {name} balance?</Trans>
            ) : (
              <Trans>How should I balance?</Trans>
            )}
          </h2>

          <p className="px-2 text-lg text-neutral-600 dark:text-neutral-400">
            {isViewingAsOther ? (
              <Trans>These payments settle {name}’s balance.</Trans>
            ) : (
              <Trans>
                Here is a list of operations you and other party members can do to balance your
                position.
              </Trans>
            )}
          </p>
        </div>
      )}

      <div className="container flex flex-col gap-4 px-2">
        {userOwesMap.length > 0 ? (
          <>
            <h3 className="text-warning-500 flex items-center px-4">
              <Icon icon="lucide.circle-alert" width={24} height={24} className="mr-3" />

              <span className="text-xl font-semibold">
                {isViewingAsOther ? (
                  <Trans>{name} owes money to people</Trans>
                ) : (
                  <Trans>You owe money to people</Trans>
                )}
              </span>
            </h3>

            {userOwesMap.map(({ participantId, amount }) => (
              <BalanceActionItem
                key={participantId}
                fromId={participant.id}
                toId={participantId}
                amount={amount}
                canTransferDebt={canTransferDebt}
              />
            ))}
          </>
        ) : (
          <div className="text-success-500 flex items-center px-4">
            <Icon icon="lucide.circle-check" width={24} height={24} className="mr-3" />

            <span className="text-xl font-semibold">
              {isViewingAsOther ? (
                <Trans>{name} is debt free!</Trans>
              ) : (
                <Trans>You&apos;re debt free!</Trans>
              )}
            </span>
          </div>
        )}

        {owedToUserMap.length > 0 ? (
          <>
            <h3 className="text-warning-500 flex items-center px-4">
              <Icon icon="lucide.circle-alert" width={24} height={24} className="mr-3" />

              <span className="text-xl font-semibold">
                {isViewingAsOther ? (
                  <Trans>People that owe {name} money</Trans>
                ) : (
                  <Trans>People that owe you money</Trans>
                )}
              </span>
            </h3>

            {owedToUserMap.map(({ participantId, amount }) => (
              <BalanceActionItem
                key={participantId}
                fromId={participantId}
                toId={participant.id}
                canTransferDebt={canTransferDebt}
                amount={amount}
              />
            ))}
          </>
        ) : (
          <div className="text-success-500 flex items-center px-4">
            <Icon icon="lucide.circle-check" width={24} height={24} className="mr-3" />

            <span className="text-xl font-semibold">
              {isViewingAsOther ? (
                <Trans>Nobody owes {name} money!</Trans>
              ) : (
                <Trans>Nobody owes you money!</Trans>
              )}
            </span>
          </div>
        )}

        {allOtherDiffs.length > 0 ? (
          <>
            <h2 className="flex items-center px-4 text-neutral-600 dark:text-neutral-400">
              <Icon icon="lucide.circle-help" width={24} height={24} className="mr-3" />

              <span className="text-xl font-semibold">
                <Trans>Other operations</Trans>
              </span>
            </h2>

            {allOtherDiffs.map(({ fromId, toId, amount }) => (
              <BalanceActionItem
                key={fromId + toId}
                canTransferDebt={canTransferDebt}
                fromId={fromId}
                toId={toId}
                amount={amount}
              />
            ))}
          </>
        ) : null}
      </div>
      <div className="h-8 shrink-0" />
    </PullToRefresh>
  );
}
