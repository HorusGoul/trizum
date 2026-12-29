import { useDarkStatusBarBackground } from "#src/lib/appearance.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { Modal, ModalOverlay } from "react-aria-components";
import { QRCodeScanner, type ScanResult, type ValidationResult } from "./QRCodeScanner.js";
import { IconButton } from "@trizum/ui/IconButton";
import { t } from "@lingui/core/macro";
import { toast } from "sonner";
import { useRef } from "react";
import { useFadeOutBackGesture } from "@trizum/stack-motion";

export interface RouteQRScannerProps {
  /** Whether the scanner is open */
  isOpen: boolean;
  /** Called when a QR code is successfully scanned */
  onScan: (value: string) => void;
  /** Called when the scanner should close */
  onClose: () => void;
  /**
   * Optional validation function to check if the scanned value is valid.
   * If validation fails, an error animation is shown and scanning continues.
   */
  validate?: (value: string) => ValidationResult;
}

/**
 * A QR scanner component designed to be used with route search params.
 * Renders as a fullscreen modal overlay with camera viewfinder.
 */
export function RouteQRScanner({ isOpen, onScan, onClose, validate }: RouteQRScannerProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  useDarkStatusBarBackground(isOpen);

  // A back gesture fades the scanner before it commits to closing it.
  useFadeOutBackGesture(isOpen, overlayRef, onClose);

  function handleResult(result: ScanResult) {
    if (result.type === "cancelled") {
      onClose();

      return;
    }

    if (result.type === "error") {
      toast.error(result.message);
      onClose();

      return;
    }

    onScan(result.value);
    trackEvent("join_qr_scanned");
  }

  return (
    <ModalOverlay
      ref={overlayRef}
      isOpen={isOpen}
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className={({ isEntering, isExiting }) =>
        `fixed inset-0 z-50 bg-black ${isEntering ? "animate-in fade-in duration-200 ease-out" : ""} ${isExiting ? "animate-out fade-out duration-150 ease-in" : ""}`
      }
    >
      <Modal className="h-full w-full">
        <div className="flex h-full flex-col">
          {/* Gradient overlay for header visibility */}
          <div className="pt-safe absolute inset-x-0 top-0 z-10 h-32 bg-gradient-to-b from-black/70 to-transparent">
            <div className="container flex h-16 items-center px-2">
              <IconButton
                icon="lucide.x"
                aria-label={t`Close`}
                className="shrink-0 text-white"
                onPress={onClose}
              />

              <h1 className="max-h-12 truncate px-4 text-xl font-medium text-white">
                <Trans>Scan QR code</Trans>
              </h1>
            </div>
          </div>

          <QRCodeScanner onResult={handleResult} validate={validate} />
        </div>
      </Modal>
    </ModalOverlay>
  );
}
