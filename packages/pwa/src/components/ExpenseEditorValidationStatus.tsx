import { t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m as motion,
  useReducedMotion,
} from "motion/react";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetContent,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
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
                <AlertButton
                  aria-haspopup="dialog"
                  onPress={() => onOpenChange(true)}
                  variant={appearance.variant}
                >
                  {content}
                </AlertButton>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </LazyMotion>
      <ModalSheet aria-label={t`Expense checks`} isOpen={isOpen} onOpenChange={onOpenChange}>
        <ModalSheetHeader>
          <ModalSheetSection>
            <ModalSheetTitle>
              <Trans>Expense checks</Trans>
            </ModalSheetTitle>
          </ModalSheetSection>
        </ModalSheetHeader>
        <ModalSheetContent>
          <ModalSheetSection className="flex flex-col gap-5 pt-2">
            <ul className="divide-y divide-neutral-950/5 rounded-2xl bg-neutral-950/5 px-4 dark:divide-white/10 dark:bg-white/5">
              {validation.issues.map((issue) => (
                <li
                  className="flex items-start gap-3 py-4"
                  key={issue.code === "field-error" ? issue.message : issue.code}
                >
                  <Icon
                    icon={appearance.icon}
                    className={
                      validation.status === "warning"
                        ? "mt-0.5 size-5 shrink-0 text-amber-500"
                        : "text-danger-500 mt-0.5 size-5 shrink-0"
                    }
                  />
                  <div>
                    <ExpenseEditorValidationIssueItem issue={issue} />
                  </div>
                </li>
              ))}
            </ul>
            <Button size="lg" color="accent" type="button" onPress={() => onOpenChange(false)}>
              <Trans>Review expense</Trans>
            </Button>
          </ModalSheetSection>
        </ModalSheetContent>
      </ModalSheet>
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

function ExpenseEditorValidationIssueItem({ issue }: { issue: ExpenseEditorValidationIssue }) {
  const currency = use(CurrencyContext);

  switch (issue.code) {
    case "missing-participants":
    case "field-error":
      return (
        <h3 className="font-medium">
          {issue.code === "field-error" ? (
            issue.message
          ) : (
            <Trans>Include at least one person</Trans>
          )}
        </h3>
      );
    case "shares-total-mismatch":
      return (
        <>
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
        </>
      );
  }
}
