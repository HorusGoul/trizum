import { Trans } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";
import type { ReactNode } from "react";

export function BalanceItem({
  name,
  amount,
  ratio,
  negative = ratio < 0,
  active = false,
  me = false,
  settled = false,
  highlight = false,
}: {
  name: string;
  amount: ReactNode;
  ratio: number;
  negative?: boolean;
  active?: boolean;
  me?: boolean;
  settled?: boolean;
  highlight?: boolean;
}) {
  return (
    <div
      aria-current={active ? "true" : undefined}
      className={cn(
        "grid min-h-12 grid-cols-2 items-center gap-3 px-1",
        me && "not-dark:rounded-2xl not-dark:bg-neutral-950/5",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-1.5 font-medium",
          !negative && "justify-end",
          active && "font-semibold",
          highlight && "before:size-1.5 before:shrink-0 before:rounded-full before:bg-accent-500",
        )}
      >
        <span className="truncate">{name}</span>
        {me && (
          <span className="text-accent-700 dark:text-accent-300 text-xs font-semibold uppercase">
            <Trans>Me</Trans>
          </span>
        )}
      </div>
      <div
        className={cn(
          "relative isolate flex min-h-9 items-center gap-1 px-2 py-1 text-right font-semibold tabular-nums wrap-anywhere",
          negative
            ? "order-first justify-end text-danger-800 dark:text-danger-300"
            : "text-success-800 dark:text-success-300",
          settled && "text-neutral-600 dark:text-neutral-400",
        )}
      >
        <div
          className={cn(
            "absolute inset-y-0 -z-10 motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out",
            negative
              ? "right-0 rounded-l-xl rounded-r-md bg-danger-100 dark:bg-danger-400/25"
              : "left-0 rounded-l-md rounded-r-xl bg-success-100 dark:bg-success-400/20",
          )}
          style={{ width: Math.abs(ratio) * 100 + "%" }}
        />
        {settled && (
          <Icon
            icon="lucide.circle-check"
            className="text-success-600 dark:text-success-400 size-5"
          />
        )}
        <span>{amount}</span>
      </div>
    </div>
  );
}
