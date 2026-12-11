export const expenseTransferKinds = ["settlement", "cross-group-out", "cross-group-in"] as const;

export type ExpenseTransferKind = (typeof expenseTransferKinds)[number];
