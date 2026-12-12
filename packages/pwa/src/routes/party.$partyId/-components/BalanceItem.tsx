import { CurrencyText } from "#src/components/CurrencyText.js";
import { useCurrentParty } from "#src/hooks/useParty.js";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import type { Balance } from "#src/models/expense.js";
import type { PartyParticipant } from "#src/models/party.js";
import { cn } from "@trizum/ui/utils";

interface BalanceItemProps {
  participant: PartyParticipant;
  stats: Balance["stats"];
  visualRatio: number;
}

export function BalanceItem({ participant, stats, visualRatio }: BalanceItemProps) {
  const { party } = useCurrentParty();
  const { viewingParticipant } = useViewingParticipant();

  const balance = stats.balance;
  const isNegative = balance < 0;
  const isActivePerspective = participant.id === viewingParticipant.id;

  const participantNode = (
    <div className={cn("flex min-w-0 items-center justify-end", isNegative && "justify-start")}>
      <span className="truncate text-lg font-medium">{participant.name}</span>
    </div>
  );

  const balanceNode = (
    <div className={cn("relative flex items-center justify-start", isNegative && "justify-end")}>
      <div
        className={cn(
          "h-10 rounded-xl bg-success-300 dark:bg-success-600",
          isNegative && "bg-danger-300 dark:bg-danger-700",
        )}
        style={{
          width: `${Math.abs(visualRatio) * 100}%`,
        }}
      />

      <CurrencyText
        amount={stats.balance}
        currency={party.currency}
        variant="inherit"
        className={cn(
          "absolute top-1/2 -translate-y-1/2 text-lg font-bold leading-none",
          isNegative ? "right-2" : "left-2",
        )}
      />
    </div>
  );

  return (
    <div
      aria-current={isActivePerspective ? "true" : undefined}
      className={cn(
        "grid grid-cols-2 items-center gap-4",
        isActivePerspective && "surface -mx-2 rounded-2xl px-2 py-1.5",
      )}
    >
      {isNegative ? (
        <>
          {balanceNode}
          {participantNode}
        </>
      ) : (
        <>
          {participantNode}
          {balanceNode}
        </>
      )}
    </div>
  );
}
