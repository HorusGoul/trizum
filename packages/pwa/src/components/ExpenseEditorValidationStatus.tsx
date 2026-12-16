import { t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m as motion,
  useReducedMotion,
} from "motion/react";
import { Dialog, DialogTrigger, Modal, ModalOverlay } from "react-aria-components";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { use } from "react";
import { CurrencyContext } from "./CurrencyContext";
import type {
  ExpenseEditorValidationIssue,
  ExpenseEditorValidationResult,
  ExpenseEditorValidationStatus,
} from "#src/lib/expenseEditor.ts";
import { Alert, AlertTitle } from "@trizum/ui/Alert";
import { AlertButton } from "@trizum/ui/AlertButton";
import { Button } from "@trizum/ui/Button";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";

interface ExpenseEditorValidationStatusProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  validation: ExpenseEditorValidationResult;
}

interface StatusAppearance {
  variant: "info" | "success" | "warning" | "destructive";
  icon: IconProps["icon"];
}

const statusAppearances: Record<ExpenseEditorValidationStatus, StatusAppearance> = {
  pristine: {
    variant: "info",
    icon: "lucide.badge-info",
  },
  incomplete: {
    variant: "info",
    icon: "lucide.badge-info",
  },
  valid: {
    variant: "success",
    icon: "lucide.circle-check",
  },
  warning: {
    variant: "warning",
    icon: "lucide.triangle-alert",
  },
  error: {
    variant: "destructive",
    icon: "lucide.circle-alert",
  },
};

export function ExpenseEditorValidationStatus({
  isOpen,
  onOpenChange,
  validation,
}: ExpenseEditorValidationStatusProps) {
  const appearance = statusAppearances[validation.status];
  const shouldReduceMotion = useReducedMotion();

  const content = (
    <>
      <Icon icon={appearance.icon} />
      <AlertTitle>
        <ExpenseEditorStatusMessage
          issueCount={validation.issues.length}
          status={validation.status}
        />
      </AlertTitle>
    </>
  );

  return (
    <div aria-live="polite" className="container px-4">
      <LazyMotion features={domAnimation}>
        <div className="grid">
          <AnimatePresence initial={false}>
            <motion.div
              key={validation.status}
              animate={{ opacity: 1, transform: "translateY(0)" }}
              className="col-start-1 row-start-1"
              exit={{
                opacity: 0,
                transform: shouldReduceMotion ? "translateY(0)" : "translateY(-3px)",
              }}
              initial={{
                opacity: 0,
                transform: shouldReduceMotion ? "translateY(0)" : "translateY(3px)",
              }}
              transition={
                shouldReduceMotion
                  ? { duration: 0.1 }
                  : { duration: 0.18, ease: [0.23, 1, 0.32, 1] }
              }
            >
              {validation.issues.length === 0 ? (
                <Alert announce={false} variant={appearance.variant}>
                  {content}
                </Alert>
              ) : (
                <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
                  <AlertButton variant={appearance.variant}>{content}</AlertButton>
                  <ExpenseEditorValidationDialog issues={validation.issues} />
                </DialogTrigger>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </LazyMotion>
    </div>
  );
}

function ExpenseEditorStatusMessage({
  issueCount,
  status,
}: {
  issueCount: number;
  status: ExpenseEditorValidationStatus;
}) {
  switch (status) {
    case "pristine":
      return <Trans>Add expense details to get started</Trans>;
    case "incomplete":
      return <Trans>Complete the required details</Trans>;
    case "valid":
      return <Trans>All expense checks passed</Trans>;
    case "warning":
      return <Plural value={issueCount} one="# warning" other="# warnings" />;
    case "error":
      return (
        <Plural
          value={issueCount}
          one="# issue must be resolved"
          other="# issues must be resolved"
        />
      );
  }
}

function ExpenseEditorValidationDialog({ issues }: { issues: ExpenseEditorValidationIssue[] }) {
  return (
    <ModalOverlay
      isDismissable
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
            "max-h-[calc(var(--visual-viewport-height)*0.9)] w-full max-w-[420px] outline-hidden",
            isEntering && "duration-200 ease-out animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={t`Expense checks`}
          className="surface-overlay shadow-overlay max-h-[inherit] overflow-y-auto rounded-3xl outline-hidden"
        >
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-col gap-3">
              <span className="bg-danger-50 text-danger-600 dark:bg-danger-950/50 dark:text-danger-300 flex size-10 items-center justify-center rounded-full">
                <Icon icon="lucide.circle-alert" className="size-5" />
              </span>
              <h2 className="text-lg font-medium">
                <Trans>Expense checks</Trans>
              </h2>
            </div>

            <ul className="flex flex-col divide-y divide-neutral-950/5 dark:divide-white/10">
              {issues.map((issue) => (
                <ExpenseEditorValidationIssueItem
                  issue={issue}
                  key={issue.code === "field-error" ? issue.message : issue.code}
                />
              ))}
            </ul>

            <Button className="font-semibold" color="accent" slot="close" type="button">
              <Trans>Review expense</Trans>
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function ExpenseEditorValidationIssueItem({ issue }: { issue: ExpenseEditorValidationIssue }) {
  const currency = use(CurrencyContext);

  switch (issue.code) {
    case "missing-participants":
    case "field-error":
      return (
        <li className="py-4">
          <h3 className="font-medium">
            {issue.code === "field-error" ? (
              issue.message
            ) : (
              <Trans>Include at least one person</Trans>
            )}
          </h3>
        </li>
      );
    case "shares-total-mismatch":
      return (
        <li className="py-4">
          <h3 className="font-medium">
            <Trans>Split total does not match</Trans>
          </h3>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>
              Shares sum up to{" "}
              <CurrencyText
                amount={issue.sharesTotal}
                currency={currency}
                className="font-semibold"
                variant="inherit"
              />
              , while the expense amount is{" "}
              <CurrencyText
                amount={issue.expenseAmount}
                currency={currency}
                className="font-semibold"
                variant="inherit"
              />
              .
            </Trans>
          </p>
        </li>
      );
  }
}
