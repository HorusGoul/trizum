import { useEffect, useRef, useState } from "react";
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
    <div {...ariaAttributes} style={style}>
      {/* Keep the inset in the content box observed by react-window when the banner or safe area changes. */}
      {index === 0 && <div aria-hidden="true" className="h-(--navigation-top)" />}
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
  expenses,
  partyId,
  hasNext,
  isLoadingNext,
  loadNext,
  onScroll,
}: {
  expenses: Expense[];
  partyId: string;
  hasNext: boolean;
  isLoadingNext: boolean;
  loadNext: () => void;
  onScroll: (list: HTMLDivElement) => void;
}) {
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
        className="navigation-scroll no-scrollbar h-full scroll-pb-[calc(var(--navigation-bottom)+5rem)] overflow-y-auto overscroll-y-contain pb-[calc(var(--navigation-bottom)+5.5rem)]"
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
