import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { useActionProp } from "@trizum/ui/useActionProp";
import { cn } from "@trizum/ui/utils";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { toast } from "sonner";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { getLogger } from "#src/lib/log.ts";
import type { Expense } from "#src/models/expense.ts";

const logger = getLogger("components", "ExpenseDeleteConfirmationDialog");

export function ExpenseDeleteConfirmationDialog({
  expense,
  onClose,
  onDeleted = onClose,
}: {
  expense: Expense | undefined;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { removeExpense } = useCurrentParty();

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
            "w-full max-w-[420px] outline-hidden",
            isEntering && "duration-200 ease-out animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={t`Delete expense`}
          className="surface-overlay shadow-overlay rounded-3xl outline-hidden"
        >
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-col gap-3">
              <span className="bg-danger-50 text-danger-500 dark:bg-danger-950/50 dark:text-danger-300 flex size-10 items-center justify-center rounded-full">
                <Icon icon="lucide.trash-2" width={20} height={20} />
              </span>
              <div className="flex flex-col gap-2">
                <h2 className="text-lg font-medium">
                  <Trans>Delete expense?</Trans>
                </h2>
                <p className="line-clamp-2 wrap-anywhere">{expense?.name}</p>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  <Trans>You can restore this expense from Timeline.</Trans>
                </p>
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
                  <Trans>Delete expense</Trans>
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
