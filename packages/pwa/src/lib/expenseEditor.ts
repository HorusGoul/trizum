import {
  convertExpenseAmount,
  getExpenseConversionFields,
  type ExpenseConversionValues,
} from "./currencyConversion";
import type { ExpenseUser } from "#src/lib/expenses.ts";
import { convertFromUnits, convertToUnits } from "#src/lib/expenses.ts";
import { createMoney, getMoneyAmount } from "#src/lib/money.ts";
import { getExpenseTotalAmount, getExpenseUnitShares, type Expense } from "#src/models/expense.ts";
import { add, equal } from "dinero.js";

export type ExpenseEditorShares = Expense["shares"];

export interface ExpenseEditorFormValues extends ExpenseConversionValues {
  name: string;
  amount: number;
  paidAt: Date;
  paidBy: ExpenseUser;
  shares: ExpenseEditorShares;
  photos: Expense["photos"];
}

// The editor assigns the full amount to one payer and cannot preserve transfers.
export function canEditExpense(expense: Expense) {
  return !expense.isTransfer && Object.keys(expense.paidBy).length === 1;
}

export function getExpenseEditorValues(expense: Expense) {
  return {
    name: expense.name,
    amount: convertFromUnits(getExpenseTotalAmount(expense)),
    paidAt: expense.paidAt,
    paidBy: Object.keys(expense.paidBy)[0],
    shares: expense.shares,
    photos: expense.photos,
    originalAmount: expense.originalAmount ?? null,
    exchangeRate: expense.exchangeRate ?? null,
  };
}

export function createExpenseFromEditorValues(values: ExpenseEditorFormValues) {
  return {
    name: values.name,
    paidAt: values.paidAt,
    paidBy: { [values.paidBy]: convertToUnits(values.amount) },
    ...getExpenseConversionFields(values),
    shares: { ...values.shares },
    photos: values.photos,
  };
}

export interface ExpenseEditorValidationValues extends ExpenseConversionValues {
  amount: number;
  name: string;
  paidBy: ExpenseUser;
  shares: ExpenseEditorShares;
}

export type ExpenseEditorValidationIssue =
  | { code: "missing-participants"; severity: "error" }
  | { code: "field-error"; severity: "error"; message: string }
  | {
      code: "shares-total-mismatch";
      severity: "error" | "warning";
      expenseAmount: number;
      sharesTotal: number;
    };

export type ExpenseEditorValidationStatus =
  | "pristine"
  | "incomplete"
  | "valid"
  | "warning"
  | "error";

export interface ExpenseEditorValidationResult {
  issues: ExpenseEditorValidationIssue[];
  status: ExpenseEditorValidationStatus;
}

export type ExpenseEditorMode = "create" | "edit";

export interface ExpenseEditorValidationOptions {
  isDirty: boolean;
  isPrefilled?: boolean;
  fieldErrors?: (string | undefined)[];
  mode: ExpenseEditorMode;
}

type ExpenseEditorValidationRule = (
  values: ExpenseEditorValidationValues,
) => ExpenseEditorValidationIssue | null;

export function getExpenseEditorUnitShares(amount: number, shares: ExpenseEditorShares) {
  const unitShares = getExpenseUnitShares({
    shares,
    paidBy: { noop: convertToUnits(amount) },
  });

  return Object.fromEntries(
    Object.entries(unitShares).map(([participantId, participantAmount]) => [
      participantId,
      Math.max(participantAmount, 0),
    ]),
  );
}

export function expenseEditorSharesMatchAmount(amount: number, shares: ExpenseEditorShares) {
  const totalAmount = createMoney(convertToUnits(amount));
  const totalSplit = createMoney(getExpenseEditorSharesTotal(amount, shares));

  return equal(totalSplit, totalAmount);
}

export function getExpenseEditorValidationIssues(values: ExpenseEditorValidationValues) {
  return expenseEditorValidationRules.flatMap((validate) => {
    const issue = validate(values);

    return issue ? [issue] : [];
  });
}

export function getExpenseEditorValidationResult(
  values: ExpenseEditorValidationValues,
  { isDirty, isPrefilled = false, mode, fieldErrors = [] }: ExpenseEditorValidationOptions,
): ExpenseEditorValidationResult {
  const issues = getExpenseEditorValidationIssues(values);

  for (const message of fieldErrors) {
    if (message) issues.push({ code: "field-error", severity: "error", message });
  }

  const hasErrors = issues.some((issue) => issue.severity === "error");
  const hasWarnings = issues.some((issue) => issue.severity === "warning");

  if (hasErrors) {
    return { issues, status: "error" };
  }

  if (hasWarnings) {
    return { issues, status: "warning" };
  }

  if (!isDirty && !isPrefilled && mode === "create") {
    return { issues, status: "pristine" };
  }

  if (!areExpenseDetailsComplete(values)) {
    return { issues, status: "incomplete" };
  }

  if (Object.keys(values.shares).length === 0) {
    return { issues: [{ code: "missing-participants", severity: "error" }], status: "error" };
  }

  return { issues, status: "valid" };
}

function getExpenseEditorSharesTotal(amount: number, shares: ExpenseEditorShares) {
  const totalSplit = Object.values(getExpenseEditorUnitShares(amount, shares)).reduce(
    (total, participantAmount) => add(total, createMoney(participantAmount)),
    createMoney(0),
  );

  return getMoneyAmount(totalSplit);
}

function areExpenseDetailsComplete(values: ExpenseEditorValidationValues) {
  const title = values.name.trim();

  return (
    title.length > 0 &&
    title.length <= 50 &&
    Number.isSafeInteger(convertToUnits(values.amount)) &&
    values.amount > 0 &&
    (!values.originalAmount ||
      (values.exchangeRate != null &&
        values.originalAmount.amount > 0 &&
        (convertExpenseAmount(values.originalAmount.amount, values.exchangeRate) ?? 0) > 0)) &&
    Boolean(values.paidBy)
  );
}

const validateSharesTotal: ExpenseEditorValidationRule = ({ amount, shares }) => {
  if (Object.keys(shares).length === 0 || expenseEditorSharesMatchAmount(amount, shares)) {
    return null;
  }

  return {
    code: "shares-total-mismatch",
    severity: "error",
    expenseAmount: convertToUnits(amount),
    sharesTotal: getExpenseEditorSharesTotal(amount, shares),
  };
};

const expenseEditorValidationRules = [validateSharesTotal] as const;
