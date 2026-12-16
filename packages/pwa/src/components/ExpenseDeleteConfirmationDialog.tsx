import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { useActionProp } from "@trizum/ui/useActionProp";
import { cn } from "@trizum/ui/utils";
import { useId } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { toast } from "sonner";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { getLogger } from "#src/lib/log.ts";
import type { Expense } from "#src/models/expense.ts";

const logger = getLogger("components", "ExpenseDeleteConfirmationDialog");

interface DeleteDialogProps {
  expense: Pick<Expense, "id" | "name" | "transferKind"> | undefined;
  onClose: () => void;
  onDeleted?: () => void;
}

export function ExpenseDeleteConfirmationDialog(props: DeleteDialogProps) {
  const { removeExpense } = useCurrentParty();

  return <ExpenseDeleteDialog {...props} removeExpense={removeExpense} />;
}

export function ExpenseDeleteDialog({
  expense,
  onClose,
  onDeleted = onClose,
  removeExpense,
}: DeleteDialogProps & { removeExpense: (id: Expense["id"]) => Promise<boolean> }) {
  const descriptionId = useId();
  const transferKind = expense?.transferKind;
  const isDebtTransfer = transferKind === "cross-group-in" || transferKind === "cross-group-out";
  const deleteLabel = isDebtTransfer ? t`Delete from this party` : t`Delete expense`;

  const [isPending, confirmDelete] = useActionProp({
    async action() {
      if (!expense) return;

      try {
        if (await removeExpense(expense.id)) {
          trackEvent("expense_deleted");
          toast.success(t`Expense deleted`);
        }
      } catch (error) {
        logger.error("Failed to delete expense", { error });
        toast.error(t`Failed to delete expense. Please try again.`);

        return;
      }

      onDeleted();
    },
  });

  return (
    <ModalOverlay
      isDismissable={!isPending}
      isKeyboardDismissDisabled={isPending}
      isOpen={!!expense}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 px-safe-or-4 py-safe-offset-6 backdrop-blur-md",
          isEntering && "duration-200 ease-out animate-in fade-in",
          isExiting && "duration-150 ease-in animate-out fade-out",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "shadow-overlay max-h-full w-full max-w-[420px] overflow-y-auto rounded-3xl outline-hidden",
            isEntering && "duration-200 ease-out animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={deleteLabel}
          aria-describedby={descriptionId}
          className="surface-overlay rounded-3xl outline-hidden"
        >
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-col gap-3">
              <span className="bg-danger-50 text-danger-500 dark:bg-danger-950/50 dark:text-danger-300 flex size-10 items-center justify-center rounded-full">
                <Icon icon="lucide.trash-2" width={20} height={20} />
              </span>
              <div className="flex flex-col gap-2">
                <h2 className="text-lg font-medium">
                  {isDebtTransfer ? (
                    <Trans>Delete this side of the transfer?</Trans>
                  ) : (
                    <Trans>Delete expense?</Trans>
                  )}
                </h2>
                <p className="line-clamp-2 wrap-anywhere">{expense?.name}</p>
                <div
                  id={descriptionId}
                  className="flex flex-col gap-2 text-sm text-neutral-600 dark:text-neutral-400"
                >
                  {isDebtTransfer && (
                    <>
                      <p>
                        {transferKind === "cross-group-out" ? (
                          <Trans>
                            This removes only this party’s entry. The debt will count toward
                            balances here again.
                          </Trans>
                        ) : (
                          <Trans>
                            This removes only this party’s entry. The debt will no longer count
                            toward balances here.
                          </Trans>
                        )}
                      </p>
                      <p>
                        <Trans>
                          The other party won’t change. To undo the transfer, open that party, check
                          the amount and date, and delete the matching entry.
                        </Trans>
                      </p>
                    </>
                  )}
                  <p>
                    <Trans>You can restore this expense from Timeline.</Trans>
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <Button
                className="font-semibold"
                color="danger"
                isPending={isPending}
                onPress={() => confirmDelete?.()}
                type="button"
              >
                <span className="flex items-center gap-2">
                  <Icon icon="lucide.trash-2" width={18} height={18} />
                  {deleteLabel}
                </span>
              </Button>
              <Button
                // eslint-disable-next-line jsx-a11y/no-autofocus -- Focus the safe action when this destructive dialog opens
                autoFocus
                color="neutral"
                isDisabled={isPending}
                onPress={onClose}
                type="button"
              >
                <Trans>Cancel</Trans>
              </Button>
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
