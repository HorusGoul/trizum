import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "@lingui/core/macro";
import { useNavigate } from "@trizum/router";
import { toast } from "sonner";
import { takeExpenseReveal } from "#src/lib/expenseLogReturn.ts";
import { List, useDynamicRowHeight, useListRef, type RowComponentProps } from "react-window";
import { useScrollRestorationCache } from "#src/hooks/useScrollRestorationCache.ts";
import type { Expense } from "#src/models/expense.js";
import { Skeleton } from "@trizum/ui/Skeleton";
import { ExpenseDeleteConfirmationDialog } from "#src/components/ExpenseDeleteConfirmationDialog.tsx";
import { ExpenseItem } from "./ExpenseItem.js";

const EXPENSE_LIST_DEFAULT_ROW_HEIGHT = 66;

interface ExpenseListRowProps {
  expenses: Expense[];
  partyId: string;
  loaderIndex: number;
  onDelete: (expenseId: string) => void;
}

function ExpenseListRow({
  ariaAttributes,
  expenses,
  index,
  loaderIndex,
  partyId,
  onDelete,
  style,
}: RowComponentProps<ExpenseListRowProps>) {
  const day = expenses[index]?.paidAt.toDateString();

  return (
    <div
      {...ariaAttributes}
      style={style}
      className="motion-safe:ease-out-strong translate-y-[var(--navigation-extra,0px)] motion-safe:transition-[translate] motion-safe:duration-250"
    >
      {/* Keep the measured inset stable. The list reserves banner space in its
          padding and all mounted rows move together, without remeasuring row 0. */}
      {index === 0 && (
        <div
          aria-hidden="true"
          className="h-[calc(var(--navigation-top)-var(--navigation-extra,0px))]"
        />
      )}
      {index === loaderIndex ? (
        <Skeleton className="h-24 w-full rounded-3xl" />
      ) : (
        <ExpenseItem
          key={expenses[index].id}
          first={day !== expenses[index - 1]?.paidAt.toDateString()}
          last={day !== expenses[index + 1]?.paidAt.toDateString()}
          partyId={partyId}
          expense={expenses[index]}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}

export function VirtualizedExpenseList({
  expenses: allExpenses,
  personalParticipantId,
  partyId,
  hasNext,
  isLoadingNext,
  loadNext,
  onScroll,
  onScrollEnd,
}: {
  expenses: Expense[];
  personalParticipantId?: string;
  partyId: string;
  hasNext: boolean;
  isLoadingNext: boolean;
  loadNext: () => void;
  onScroll: (list: HTMLDivElement) => void;
  onScrollEnd: () => void;
}) {
  const navigate = useNavigate();

  const expenses = personalParticipantId
    ? allExpenses.filter(
        (expense) => expense.paidBy[personalParticipantId] || expense.shares[personalParticipantId],
      )
    : allExpenses;

  const listRef = useListRef(null);
  const [deleteId, setDeleteId] = useState<string>();
  const scrollRestorationCache = useScrollRestorationCache(`party-${partyId}-expense-list`);

  const rowHeight = useDynamicRowHeight({
    defaultRowHeight: EXPENSE_LIST_DEFAULT_ROW_HEIGHT,
    key: partyId,
    initialRowHeights: expenses.map(
      (expense) =>
        scrollRestorationCache.initialRowHeights.get(expense.id) ?? EXPENSE_LIST_DEFAULT_ROW_HEIGHT,
    ),
  });

  const loaderIndex = hasNext ? expenses.length : -1;
  const rowCount = expenses.length + (hasNext ? 1 : 0);
  const requestedNextPageRef = useRef(false);

  // Wait for the new chunk to reach the list. Never reset scroll for a remote
  // addition, an edit, or a return from viewing the same expense.
  const reveal = useRef<string>(undefined);
  useLayoutEffect(() => {
    reveal.current = takeExpenseReveal(partyId) ?? reveal.current;
    const createdId = reveal.current;

    if (!createdId || !listRef.current) return;

    const index = expenses.findIndex((expense) => expense.id === createdId);

    if (index < 0 && !allExpenses.some((expense) => expense.id === createdId)) return;

    reveal.current = undefined;

    if (index >= 0) {
      listRef.current.scrollToRow({ index, align: "center", behavior: "instant" });

      return;
    }

    // Personal mode hides this row. Keep the filter and the current position.
    toast.success(t`Expense added`, {
      id: "add-expense",
      action: {
        label: t`Open expense`,
        onClick: () =>
          void navigate({
            to: "/party/$partyId/expense/$expenseId",
            params: { partyId, expenseId: createdId },
          }),
      },
    });
  }, [allExpenses, expenses, listRef, navigate, partyId]);

  // Restore pixels against the same measured layout, keyed by expense rather than row index.
  useEffect(() => {
    scrollRestorationCache.setRowHeights(
      new Map(
        expenses.map((expense, index) => [
          expense.id,
          rowHeight.getRowHeight(index) ?? EXPENSE_LIST_DEFAULT_ROW_HEIGHT,
        ]),
      ),
    );
  }, [expenses, rowHeight, scrollRestorationCache]);

  return (
    <div className="min-h-0 flex-1">
      <List
        className="navigation-scroll no-scrollbar h-full scroll-pb-[calc(var(--navigation-bottom)+5rem)] overflow-y-auto overscroll-y-contain pb-[calc(var(--navigation-bottom)+5.5rem+var(--navigation-extra,0px))]"
        data-testid="expense-log-list"
        defaultScrollOffset={scrollRestorationCache.initialScrollTop}
        listRef={listRef}
        onRowsRendered={(visibleRows) => {
          if (!isLoadingNext) {
            requestedNextPageRef.current = false;
          }

          const shouldLoadNext =
            loaderIndex >= 0 &&
            visibleRows.stopIndex >= loaderIndex &&
            !isLoadingNext &&
            !requestedNextPageRef.current;

          if (shouldLoadNext) {
            requestedNextPageRef.current = true;
            loadNext();
          }
        }}
        onScroll={(event) => {
          onScroll(event.currentTarget);
          scrollRestorationCache.setScrollTop(event.currentTarget.scrollTop);
        }}
        onScrollEnd={onScrollEnd}
        overscanCount={10}
        rowComponent={ExpenseListRow}
        rowCount={rowCount}
        rowHeight={rowHeight}
        rowProps={{ expenses, partyId, loaderIndex, onDelete: setDeleteId }}
        style={{ height: "100%", width: "100%" }}
      />
      <ExpenseDeleteConfirmationDialog
        expense={deleteId ? expenses.find((expense) => expense.id === deleteId) : undefined}
        onClose={() => setDeleteId(undefined)}
      />
    </div>
  );
}
