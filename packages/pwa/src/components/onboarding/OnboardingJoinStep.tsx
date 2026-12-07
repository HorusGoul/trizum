import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { Button } from "@trizum/ui/Button";
import { CardButton } from "@trizum/ui/CardButton";
import { Icon } from "@trizum/ui/Icon";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { useState, type ReactNode } from "react";
import { RouteQRScanner } from "#src/components/RouteQRScanner.tsx";
import type { UseRouteQRScannerReturn } from "#src/components/useRouteQRScanner.ts";
import { parseQRCodeForPartyId } from "#src/lib/qr.ts";

function parsePartyId(value: string): DocumentId | null {
  // SAFETY: parseQRCodeForPartyId only returns strings that passed isValidDocumentId.
  return parseQRCodeForPartyId(value) as DocumentId | null;
}

function getLinkError(value: string) {
  if (parsePartyId(value)) return null;

  return value.includes("/") ? t`Invalid trizum party link` : t`Invalid trizum party code`;
}

function validateScannedCode(value: string) {
  return parsePartyId(value) ? (true as const) : t`Not a valid trizum party code`;
}

export interface OnboardingJoinStepProps {
  /** Called with the party to open once a valid code is scanned or entered. */
  onJoinedPartyId: (partyId: DocumentId) => void;
  /**
   * Scanner state kept in the host route's search params, from `useRouteQRScanner`,
   * so Back closes the camera before it leaves the step.
   */
  scanner: UseRouteQRScannerReturn;
  /** Extra guidance under the form, such as "Ask a friend for their invite link." */
  footerHint?: ReactNode;
}

/** Join a party by scanning its QR code or pasting its invite link or code. */
export function OnboardingJoinStep({
  onJoinedPartyId,
  scanner,
  footerHint,
}: OnboardingJoinStepProps) {
  const [link, setLink] = useState("");
  const [isTouched, setIsTouched] = useState(false);
  const linkError = link.trim() ? getLinkError(link) : null;
  const showError = isTouched && linkError !== null;

  function handleScan(value: string) {
    const partyId = parsePartyId(value);

    if (partyId) onJoinedPartyId(partyId);
  }

  return (
    <div className="flex flex-col gap-4">
      <CardButton onPress={scanner.openScanner}>
        <Icon
          icon="lucide.scan-qr-code"
          width={24}
          height={24}
          className="text-neutral-600 dark:text-neutral-400"
        />
        <div className="flex flex-1 flex-col">
          <span className="text-lg font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Scan QR code</Trans>
          </span>
          <span className="text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>Use your camera to scan a trizum invite</Trans>
          </span>
        </div>
      </CardButton>

      <form
        className="surface flex flex-col gap-4 rounded-3xl p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setIsTouched(true);

          const partyId = parsePartyId(link);

          if (partyId) onJoinedPartyId(partyId);
        }}
      >
        <AppTextField
          label={t`Link or code`}
          description={t`Paste the invite link or code someone shared with you`}
          value={link}
          onChange={(value) => {
            setLink(value);
            setIsTouched(true);
          }}
          spellCheck="false"
          errorMessage={showError ? linkError : undefined}
          isInvalid={showError}
        />

        <Button
          color="accent"
          size="lg"
          type="submit"
          className="font-semibold"
          isDisabled={!link.trim() || linkError !== null}
        >
          <Trans>Join party</Trans>
        </Button>
      </form>

      {footerHint ? (
        <p className="px-2 text-center text-sm text-neutral-600 dark:text-neutral-400">
          {footerHint}
        </p>
      ) : null}

      <RouteQRScanner
        isOpen={scanner.isOpen}
        onScan={handleScan}
        onClose={scanner.closeScanner}
        validate={validateScannedCode}
      />
    </div>
  );
}
