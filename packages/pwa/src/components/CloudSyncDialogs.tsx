import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { use, type FormEvent, type ReactNode } from "react";
import { useStackIsAnimated, useStackPresentation } from "@trizum/router/stack";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { MotionConfig, LazyMotion, domAnimation, m as motion } from "motion/react";
import { getAuthCallbackErrorContent } from "#src/lib/authCallbackErrors.ts";
import { Alert, AlertDescription } from "@trizum/ui/Alert";
import { Button } from "@trizum/ui/Button";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";

export type CloudActionDialogType =
  | "connect-apple"
  | "connect-google"
  | "password-link"
  | "sign-out";

export function CloudSyncSwitchDialog({
  isOpen,
  onSignOut,
  onUseCloudData,
}: {
  isOpen: boolean;
  onSignOut: () => void;
  onUseCloudData: () => void;
}) {
  return (
    <ModalOverlay
      isDismissable={false}
      isKeyboardDismissDisabled
      isOpen={isOpen}
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/60 px-safe-or-4 py-safe-offset-6 backdrop-blur-md",
          isEntering && "duration-200 ease-out motion-safe:animate-in fade-in",
          isExiting && "duration-150 ease-in motion-safe:animate-out fade-out",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "w-full max-w-[420px] outline-hidden",
            isEntering && "duration-200 ease-out motion-safe:animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in motion-safe:animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={t`Use your account data on this device?`}
          className="surface-overlay shadow-overlay rounded-3xl outline-hidden"
        >
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-col gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-50">
                <Icon icon="lucide.cloud-download" width={20} height={20} />
              </span>
              <div className="flex flex-col gap-2">
                <h2 className="text-lg font-medium">
                  <Trans>Use your account data on this device?</Trans>
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  <Trans>
                    This device already has local data. If you switch to your account, this device
                    will use your synced data instead. Your local data won’t be merged.
                  </Trans>
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <Button className="font-semibold" color="accent" onPress={onUseCloudData}>
                <span className="flex items-center gap-2">
                  <Icon icon="lucide.cloud-download" width={18} height={18} />
                  <Trans>Use account data</Trans>
                </span>
              </Button>
              <Button
                className="text-danger-700 dark:text-danger-300 font-semibold"
                color="neutral"
                onPress={onSignOut}
              >
                <span className="flex items-center gap-2">
                  <Icon icon="lucide.log-out" width={18} height={18} />
                  <Trans>Sign out</Trans>
                </span>
              </Button>
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function AuthCallbackErrorDialog({
  error,
  isOpen,
  onOpenChange,
}: {
  error: string | null;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const content = error ? getAuthCallbackErrorContent(error) : null;

  return (
    <ModalOverlay
      isDismissable
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/60 px-safe-or-4 py-safe-offset-6 backdrop-blur-md",
          isEntering && "duration-200 ease-out motion-safe:animate-in fade-in",
          isExiting && "duration-150 ease-in motion-safe:animate-out fade-out",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "w-full max-w-[420px] outline-hidden",
            isEntering && "duration-200 ease-out motion-safe:animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in motion-safe:animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={content?.title ?? t`Authentication error`}
          className="surface-overlay shadow-overlay rounded-3xl outline-hidden"
        >
          {content ? (
            <div className="flex flex-col gap-5 p-5 sm:p-6">
              <div className="flex flex-col gap-3">
                <span className="bg-danger-50 text-danger-600 dark:bg-danger-950/50 dark:text-danger-300 flex size-10 items-center justify-center rounded-full">
                  <Icon icon="lucide.circle-alert" width={20} height={20} />
                </span>
                <div className="flex flex-col gap-2">
                  <h2 className="text-lg font-medium">{content.title}</h2>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    {content.description}
                  </p>
                </div>
              </div>

              <Button
                className="font-semibold"
                color="accent"
                onPress={() => {
                  onOpenChange(false);
                }}
                type="button"
              >
                <Trans>Got it</Trans>
              </Button>
            </div>
          ) : null}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function CloudSyncSignInDialog({
  children,
  isOpen,
  onOpenChange,
  showHeader,
}: {
  children: ReactNode;
  isOpen: boolean;
  onOpenChange: () => void;
  showHeader: boolean;
}) {
  // As a modal entry of an animated stack, the stack moves this dialog in and out.
  const isAnimatedStack = useStackIsAnimated();
  const stackOwnsMotion = useStackPresentation() === "modal" && isAnimatedStack;

  return (
    <ModalOverlay
      data-stack-modal-backdrop=""
      isDismissable
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          onOpenChange();
        }
      }}
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 dark:bg-black/60 p-0 backdrop-blur-md sm:items-center sm:px-safe-or-4 sm:py-safe-offset-6",
          !stackOwnsMotion && isEntering && "duration-200 ease-out motion-safe:animate-in fade-in",
          !stackOwnsMotion && isExiting && "duration-150 ease-in motion-safe:animate-out fade-out",
        )
      }
    >
      <Modal
        data-stack-modal-panel=""
        className={({ isEntering, isExiting }) =>
          cn(
            "h-full w-full outline-hidden sm:h-auto sm:max-w-[420px]",
            !stackOwnsMotion &&
              isEntering &&
              "duration-200 ease-out motion-safe:animate-in fade-in zoom-in-95",
            !stackOwnsMotion &&
              isExiting &&
              "duration-150 ease-in motion-safe:animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={t`Sign in`}
          className="surface-overlay shadow-overlay relative flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden outline-hidden sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl"
        >
          <IconButton
            aria-label={t`Close sign-in`}
            className="right-safe-offset-2 top-safe-offset-2 absolute sm:top-2 sm:right-2"
            icon="lucide.x"
            onPress={onOpenChange}
          />
          <div className="pb-safe-offset-5 pt-safe-offset-14 px-safe-or-5 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto sm:p-6 sm:pt-14">
            {showHeader ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <img
                  alt=""
                  className="size-12 rounded-2xl"
                  height={48}
                  src="/pwa-64x64.png"
                  width={48}
                />
                <h2 className="text-lg font-medium">
                  <Trans>Sign in</Trans>
                </h2>
              </div>
            ) : null}

            {children}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function AuthErrorAlert({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <Icon icon="lucide.circle-alert" />
      <AlertDescription className="min-w-0 [overflow-wrap:anywhere]">{message}</AlertDescription>
    </Alert>
  );
}

export function AuthButtonIcon({
  icon,
  isPending,
}: {
  icon: IconProps["icon"];
  isPending: boolean;
}) {
  return (
    <Icon
      className={cn(isPending && "motion-safe:animate-spin")}
      icon={isPending ? "lucide.loader-circle" : icon}
      width={18}
      height={18}
    />
  );
}

export function CloudAuthLoadingState() {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <output
          aria-label={t`Finishing sign in`}
          className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center"
        >
          <motion.span
            animate={{ rotate: 360 }}
            className="flex size-12 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-50"
            transition={{ duration: 0.9, ease: "linear", repeat: Infinity }}
          >
            <Icon icon="lucide.loader-circle" width={24} height={24} />
          </motion.span>
          <p className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
            <Trans>Finishing sign in</Trans>
          </p>
        </output>
      </LazyMotion>
    </MotionConfig>
  );
}

export function MagicLinkSentState({
  email,
  message,
  onTryAgain,
}: {
  email: string;
  message: string;
  onTryAgain: () => void;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <motion.div
          className="flex flex-1 flex-col items-center justify-center gap-5 py-8 text-center"
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          <motion.span
            className="bg-success-100 text-success-700 dark:bg-success-950/60 dark:text-success-200 flex size-16 items-center justify-center rounded-full"
            initial={{ scale: 0.72 }}
            animate={{ scale: [0.72, 1.08, 1] }}
            transition={{ delay: 0.04, duration: 0.38, ease: "easeOut" }}
          >
            <Icon icon="lucide.mail-check" width={28} height={28} />
          </motion.span>
          <div className="flex flex-col gap-2">
            <h3 className="text-base font-medium">{message}</h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>We sent a sign-in link to {email}. Open it to finish signing in.</Trans>
            </p>
          </div>
          <Button color="neutral" onPress={onTryAgain} type="button">
            <span className="flex items-center gap-2">
              <Icon icon="lucide.refresh-cw" width={18} height={18} />
              <Trans>Try another email</Trans>
            </span>
          </Button>
        </motion.div>
      </LazyMotion>
    </MotionConfig>
  );
}

export function SignInSuccessOverlay({ exitAnimationMs }: { exitAnimationMs: number }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <motion.div
          className="py-safe-offset-6 px-safe-or-4 fixed inset-0 z-[60] flex items-center justify-center bg-white/90 backdrop-blur-md dark:bg-black/90"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: exitAnimationMs / 1000, ease: "easeOut" }}
        >
          <motion.div
            className="w-full max-w-[420px]"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <SignInSuccessAnimation />
          </motion.div>
        </motion.div>
      </LazyMotion>
    </MotionConfig>
  );
}

function SignInSuccessAnimation() {
  return (
    <motion.div
      className="flex flex-col items-center gap-3 px-5 py-8 text-center"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <motion.span
        className="bg-success-100 text-success-700 dark:bg-success-950/60 dark:text-success-200 flex size-16 items-center justify-center rounded-full"
        initial={{ scale: 0.6 }}
        animate={{ scale: [0.6, 1.1, 1] }}
        transition={{ duration: 0.42, ease: "easeOut" }}
      >
        <Icon icon="lucide.check" width={32} height={32} />
      </motion.span>
      <motion.p
        className="text-base font-medium"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12, duration: 0.2, ease: "easeOut" }}
      >
        <Trans>Signed in</Trans>
      </motion.p>
    </motion.div>
  );
}

export function CloudActionConfirmationDialog({
  action,
  email,
  hasPasswordAccount,
  isPending,
  onConfirm,
  onOpenChange,
}: {
  action: CloudActionDialogType | null;
  email: string;
  hasPasswordAccount: boolean;
  isPending: boolean;
  onConfirm: (action: CloudActionDialogType) => Promise<void>;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const config = action ? getCloudActionDialogConfig({ action, email, hasPasswordAccount }) : null;

  return (
    <ModalOverlay
      isDismissable={!isPending}
      isOpen={Boolean(action)}
      onOpenChange={onOpenChange}
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/60 px-safe-or-4 py-safe-offset-6 backdrop-blur-md",
          isEntering && "duration-200 ease-out motion-safe:animate-in fade-in",
          isExiting && "duration-150 ease-in motion-safe:animate-out fade-out",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "w-full max-w-[420px] outline-hidden",
            isEntering && "duration-200 ease-out motion-safe:animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in motion-safe:animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={config?.title ?? t`Confirm action`}
          className="surface-overlay shadow-overlay rounded-3xl outline-hidden"
        >
          {config && action ? (
            <div className="flex flex-col gap-5 p-5 sm:p-6">
              <div className="flex flex-col gap-3">
                <span
                  className={cn(
                    "flex size-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-50",
                    config.tone === "danger" &&
                      "bg-danger-50 text-danger-500 dark:bg-danger-950/50 dark:text-danger-300",
                  )}
                >
                  <Icon icon={config.icon} width={20} height={20} />
                </span>
                <div className="flex flex-col gap-2">
                  <h2 className="text-lg font-medium">{config.title}</h2>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    {config.description}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <Button
                  className="font-semibold"
                  color={config.tone === "danger" ? "danger" : "accent"}
                  isDisabled={isPending}
                  onPress={() => {
                    void onConfirm(action);
                  }}
                  type="button"
                >
                  <span className="flex items-center gap-2">
                    <AuthButtonIcon icon={config.icon} isPending={isPending} />
                    {config.actionLabel}
                  </span>
                </Button>
                <Button
                  color="neutral"
                  isDisabled={isPending}
                  onPress={() => {
                    onOpenChange(false);
                  }}
                  type="button"
                >
                  <Trans>Cancel</Trans>
                </Button>
              </div>
            </div>
          ) : null}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

interface CloudActionDialogConfig {
  actionLabel: string;
  description: ReactNode;
  icon: IconProps["icon"];
  title: string;
  tone?: "danger";
}

function getCloudActionDialogConfig({
  action,
  email,
  hasPasswordAccount,
}: {
  action: CloudActionDialogType;
  email: string;
  hasPasswordAccount: boolean;
}): CloudActionDialogConfig {
  switch (action) {
    case "connect-apple":
      return {
        actionLabel: t`Connect Apple`,
        description: (
          <Trans>
            trizum will open Apple so you can add it as a sign-in method for this account.
          </Trans>
        ),
        icon: "brand.apple",
        title: t`Connect Apple?`,
      };
    case "connect-google":
      return {
        actionLabel: t`Connect Google`,
        description: (
          <Trans>
            trizum will open Google so you can add it as a sign-in method for this account.
          </Trans>
        ),
        icon: "brand.google",
        title: t`Connect Google?`,
      };
    case "password-link":
      return {
        actionLabel: t`Email password link`,
        description: hasPasswordAccount ? (
          <Trans>
            We will email a password link to {email}. Your current password keeps working until you
            change it.
          </Trans>
        ) : (
          <Trans>
            We will email a password setup link to {email}. Password sign-in starts working after
            you add one.
          </Trans>
        ),
        icon: "lucide.key-round",
        title: hasPasswordAccount ? t`Email password link?` : t`Set up password?`,
      };
    case "sign-out":
      return {
        actionLabel: t`Sign out`,
        description: <Trans>Sync will stop on this device. Your local data will stay here.</Trans>,
        icon: "lucide.log-out",
        title: t`Sign out?`,
      };
  }
}

export function DeleteAccountDialog({
  canSubmit,
  confirmation,
  errorMessage,
  isOpen,
  isPending,
  onConfirmationChange,
  onOpenChange,
  onSubmit,
}: {
  canSubmit: boolean;
  confirmation: string;
  errorMessage: string | null;
  isOpen: boolean;
  isPending: boolean;
  onConfirmationChange: (value: string) => void;
  onOpenChange: (isOpen: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <ModalOverlay
      isDismissable={!isPending}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/60 px-safe-or-4 py-safe-offset-6 backdrop-blur-md",
          isEntering && "duration-200 ease-out motion-safe:animate-in fade-in",
          isExiting && "duration-150 ease-in motion-safe:animate-out fade-out",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "w-full max-w-[420px] outline-hidden",
            isEntering && "duration-200 ease-out motion-safe:animate-in fade-in zoom-in-95",
            isExiting && "duration-150 ease-in motion-safe:animate-out fade-out zoom-out-95",
          )
        }
      >
        <Dialog
          aria-label={t`Delete account`}
          className="surface-overlay shadow-overlay rounded-3xl outline-hidden"
        >
          <form className="flex flex-col gap-5 p-5 sm:p-6" onSubmit={onSubmit}>
            <div className="flex flex-col gap-2">
              <h2 className="text-lg font-medium">
                <Trans>Delete account?</Trans>
              </h2>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                <Trans>
                  This permanently deletes your account, sign-in methods, and sync settings. Your
                  local data on this device will remain. Deleting your account does not cancel a
                  store subscription, and Premium purchases cannot be moved to a new trizum account.
                  Manage any active subscription before continuing.
                </Trans>
              </p>
            </div>

            {errorMessage ? <AuthErrorAlert message={errorMessage} /> : null}

            <AppTextField
              description={t`Type "delete account" to confirm.`}
              isDisabled={isPending}
              label={t`Confirmation`}
              onChange={onConfirmationChange}
              value={confirmation}
            />

            <div className="flex flex-col gap-3">
              <Button color="danger" isDisabled={!canSubmit || isPending} type="submit">
                <span className="flex items-center gap-2">
                  <Icon icon="lucide.trash-2" width={18} height={18} />
                  <Trans>Delete account</Trans>
                </span>
              </Button>
              <Button
                color="neutral"
                isDisabled={isPending}
                onPress={() => {
                  onOpenChange(false);
                }}
                type="button"
              >
                <Trans>Cancel</Trans>
              </Button>
            </div>
          </form>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
