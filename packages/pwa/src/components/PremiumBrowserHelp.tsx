import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { IconButton } from "@trizum/ui/IconButton";

export function PremiumBrowserHelp({ onClose }: { onClose: () => void }) {
  return (
    <ModalOverlay
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className="px-safe-or-4 py-safe-offset-6 fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md dark:bg-black/60"
    >
      <Modal className="w-full max-w-[420px] outline-hidden">
        <Dialog
          aria-label={t`trizum Premium`}
          className="surface-overlay shadow-overlay relative rounded-3xl p-6 text-neutral-950 outline-hidden dark:text-neutral-50"
        >
          <IconButton
            icon="lucide.x"
            aria-label={t`Close Premium`}
            className="absolute top-2 right-2"
            onPress={onClose}
          />
          <h2 className="pr-8 text-lg font-bold">
            <Trans>Premium in the mobile app</Trans>
          </h2>
          <PremiumBrowserInstructions />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function PremiumBrowserInstructions() {
  return (
    <>
      <p className="mt-4 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        <Trans>
          Purchases and restores are available in the trizum app installed from the App Store or
          Google Play.
        </Trans>
      </p>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed">
        <li>
          <Trans>
            Open the installed trizum app and sign in to the account you want to use for Premium.
          </Trans>
        </li>
        <li>
          <Trans>
            Go to Profile → Premium to choose a plan, or use Restore purchases if you already
            redeemed your code.
          </Trans>
        </li>
      </ol>
    </>
  );
}
