import { useLingui } from "@lingui/react";
import { cn } from "@trizum/ui/utils";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { type CurrencyCode } from "#src/lib/money.ts";

export interface CurrencyTextProps extends React.HTMLAttributes<HTMLSpanElement> {
  amount: number;
  currency: CurrencyCode;
  variant?: "diff" | "default" | "inherit";
  format?: "$0.00" | "0.00";
}

export function CurrencyText({
  amount,
  currency,
  className,
  variant = "default",
  format = "$0.00",
  ...props
}: CurrencyTextProps) {
  const { i18n } = useLingui();
  let color = "text-neutral-950 dark:text-white";

  if (variant === "diff") {
    if (amount < 0) {
      color = "text-danger-600 dark:text-danger-400";
    }

    if (amount > 0) {
      color = "text-success-600 dark:text-success-400";
    }
  }

  if (variant === "inherit") {
    color = "text-inherit";
  }

  return (
    <span className={cn(color, className)} {...props}>
      {formatCurrencyAmount(amount, currency, format, i18n.locale)}
    </span>
  );
}
