import type { ReactNode } from "react";

interface ExpenseSectionProps {
  title: string;
  children: ReactNode;
}

export function ExpenseSection({ title, children }: ExpenseSectionProps) {
  return (
    <dl className="flex flex-col gap-2">
      <dt className="px-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">{title}</dt>
      {children}
    </dl>
  );
}
