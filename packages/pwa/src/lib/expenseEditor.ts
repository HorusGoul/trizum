import { convertExpenseAmount, type ExpenseConversionValues } from "./currencyConversion";
import type { ExpenseUser } from "#src/lib/expenses.ts";
import { convertToUnits } from "#src/lib/expenses.ts";
import { createMoney, getMoneyAmount } from "#src/lib/money.ts";
import { getExpenseUnitShares, type Expense } from "#src/models/expense.ts";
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

export interface ExpenseEditorValidationValues extends ExpenseConversionValues {
  amount: number;
  name: string;
  paidBy: ExpenseUser;
  shares: ExpenseEditorShares;
}

export interface ExpenseEditorValidationIssue {
  code: "shares-total-mismatch";
  severity: "error" | "warning";
  expenseAmount: number;
  sharesTotal: number;
}

export type ExpenseEditorValidationStatus =
  | "pristine"
  | "incomplete"
  | "valid"
  | "warning"
  | "error";

export interface ExpenseEditorValidationResult {
  issues: ExpenseEditorValidationIssue[];
  missingField?: "shares";
  status: ExpenseEditorValidationStatus;
}

export type ExpenseEditorMode = "create" | "edit";

export interface ExpenseEditorValidationOptions {
  isDirty: boolean;
  isPrefilled?: boolean;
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
  { isDirty, isPrefilled = false, mode }: ExpenseEditorValidationOptions,
): ExpenseEditorValidationResult {
  const issues = getExpenseEditorValidationIssues(values);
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
    return { issues, status: "incomplete", missingField: "shares" };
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
