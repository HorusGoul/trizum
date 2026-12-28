import { useState } from "react";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { Icon } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { Button } from "@trizum/ui/Button";
import { PullToRefresh } from "@trizum/ui/PullToRefresh";
import { useEligibleDebtTransferParties } from "#src/hooks/useEligibleDebtTransferParties.ts";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { usePartyBalances } from "#src/hooks/usePartyBalances.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useScrollRestoration } from "#src/hooks/useScrollRestoration.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { simplifyBalanceTransactions, type SimplifiedTransaction } from "#src/models/expense.ts";
import type { BalancesSortedBy } from "#src/models/party.ts";
import { BalanceActionItem } from "./BalanceActionItem.tsx";
import { BalanceItem } from "./BalanceItem.tsx";
import { TransferDebtAction } from "./TransferDebtAction.tsx";
import { BalanceExplanation, type Explanation } from "./BalanceExplanation.tsx";

const preference = "trizum.balances.collapsed";

function initialCollapsed() {
  try {
    return localStorage.getItem(preference) === "true";
  } catch {
    return false;
  }
}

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

  const {
    viewingParticipant: view,
    currentParticipant: me,
    isViewingAsOther,
  } = useViewingParticipant();

  const balances = usePartyBalances(party.id);
  const canTransfer = useEligibleDebtTransferParties().length > 0;
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [othersOpen, setOthersOpen] = useState(true);
  const [topic, setTopic] = useState<Explanation>();
  useScrollRestoration({ cacheKey: `party-${party.id}-balances`, scrollElementRef: panelRef });
  const rows = Object.values(balances).filter((b) => b.stats.balance !== 0);
  rows.sort((a, b) =>
    sortedBy === "name"
      ? party.participants[a.participantId].name.localeCompare(
          party.participants[b.participantId].name,
        )
      : (sortedBy === "balance-ascending" ? 1 : -1) * (a.stats.balance - b.stats.balance),
  );
  const plan = simplifyBalanceTransactions(balances);
  const involvesView = (tx: SimplifiedTransaction) => tx.fromId === view.id || tx.toId === view.id;
  const personal = plan.filter(involvesView);
  const others = plan.filter((tx) => !involvesView(tx));
  const balance = balances[view.id].stats.balance;
  const name = view.name;
  const total = formatCurrencyAmount(Math.abs(balance), party.currency, "$0.00");

  const heading =
    balance < 0
      ? isViewingAsOther
        ? t`${name} owes ${total}`
        : t`You owe ${total}`
      : isViewingAsOther
        ? t`${name} gets back ${total}`
        : t`You get back ${total}`;

  function toggle() {
    setCollapsed(!collapsed);

    try {
      localStorage.setItem(preference, String(!collapsed));
    } catch {
      // Storage can be unavailable in private browsing. Keep the in-memory choice.
    }
  }

  const debts = plan.filter((tx) => tx.fromId === me.id);
  const transferList = debts.some(involvesView) ? personal : others;

  function payments(items: SimplifiedTransaction[]) {
    return (
      <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
        {items.map((tx) => (
          <BalanceActionItem
            key={JSON.stringify([tx.fromId, tx.toId])}
            {...tx}
            onExplain={() => setTopic(tx)}
          />
        ))}
        {items === personal && (
          <RowButton
            className="flex min-h-12 items-center gap-2 py-3 ps-3 pe-4 text-left text-sm font-medium"
            aria-haspopup="dialog"
            onPress={() => setTopic("amount")}
          >
            <span className="grid w-9 shrink-0 place-items-center">
              <Icon icon="lucide.calculator" className="size-5 text-neutral-500" />
            </span>
            <span className="flex-1">
              <Trans>Why this amount?</Trans>
            </span>
            <Icon icon="lucide.chevron-right" className="size-5 text-neutral-500" />
          </RowButton>
        )}
        {canTransfer && items === transferList && debts.length > 0 && (
          <TransferDebtAction debts={debts} />
        )}
      </div>
    );
  }

  return (
    <PullToRefresh scrollElementRef={panelRef} refreshAction={onRefresh}>
      <div className="container flex flex-col gap-5 px-4 pt-3 pb-[calc(var(--navigation-bottom)+1.5rem)]">
        {personal.length ? (
          <section>
            <h2>
              <RowButton
                aria-expanded={!collapsed}
                className="flex min-h-14 items-center justify-between gap-2 px-1 text-left text-xl font-semibold tracking-tight wrap-anywhere"
                onPress={toggle}
              >
                {heading}
                <Icon
                  icon="lucide.chevron-down"
                  className={collapsed ? "size-5 shrink-0" : "size-5 shrink-0 rotate-180"}
                />
              </RowButton>
            </h2>
            {!collapsed && payments(personal)}
          </section>
        ) : !rows.length ? (
          <div className="surface mt-4 flex flex-col items-center rounded-3xl px-6 py-8 text-center">
            <span className="mb-4 grid size-14 place-items-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Icon icon="lucide.circle-check" className="size-8" />
            </span>
            <h2 className="text-xl font-semibold tracking-tight">
              <Trans>Everyone’s settled</Trans>
            </h2>
            <p className="mt-2 max-w-64 text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>When someone owes money, you’ll see who to pay and how much here.</Trans>
            </p>
          </div>
        ) : (
          <h2 className="px-1 pt-3 text-xl font-semibold">
            {isViewingAsOther ? <Trans>{name} is settled</Trans> : <Trans>You’re settled</Trans>}
          </h2>
        )}
        <section>
          <div
            className={
              rows.length
                ? "flex flex-wrap items-center justify-between gap-x-1 px-1"
                : "flex justify-center"
            }
          >
            {rows.length > 0 && (
              <h2 className="text-xl font-semibold tracking-tight">
                <Trans context="Balance list heading">Balances</Trans>
              </h2>
            )}
            <Button
              color="transparent"
              className="text-accent-700 dark:text-accent-300 min-h-11 w-auto px-0 text-sm"
              onPress={() => setTopic("guide")}
            >
              <Trans>How settling works</Trans>
            </Button>
          </div>
          {rows.map(({ participantId, stats, visualRatio }) => (
            <BalanceItem
              key={participantId}
              name={party.participants[participantId].name}
              active={participantId === view.id}
              me={!isViewingAsOther && participantId === me.id}
              amount={
                <>
                  {stats.balance > 0 ? "+" : ""}
                  {formatCurrencyAmount(stats.balance, party.currency, "$0.00")}
                </>
              }
              ratio={Math.sign(stats.balance) * Math.abs(visualRatio)}
            />
          ))}
        </section>
        {others.length > 0 && (
          <section>
            <h2>
              <RowButton
                aria-expanded={othersOpen}
                className="flex min-h-12 items-center justify-between px-1 text-xl font-semibold tracking-tight"
                onPress={() => setOthersOpen(!othersOpen)}
              >
                <Trans>Other payments</Trans>
                <Icon
                  icon="lucide.chevron-down"
                  className={othersOpen ? "size-5 rotate-180" : "size-5"}
                />
              </RowButton>
            </h2>
            {othersOpen && payments(others)}
          </section>
        )}
      </div>
      <BalanceExplanation
        topic={topic}
        onChange={setTopic}
        balances={balances}
        participantId={view.id}
        plan={plan}
      />
    </PullToRefresh>
  );
}
