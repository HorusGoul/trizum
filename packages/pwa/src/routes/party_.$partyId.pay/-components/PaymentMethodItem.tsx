import { Trans, useLingui } from "@lingui/react/macro";
import { IconButton } from "@trizum/ui/IconButton";
import { Icon } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { RowLink } from "@trizum/ui/RowLink";
import { useId, type KeyboardEvent } from "react";
import { trackEvent } from "#src/lib/analytics.ts";
import { isExternalHref } from "#src/lib/externalHref.ts";
import {
  getPaymentHandle,
  getPaymentRequestLink,
  paymentMethodLabels,
  type PaymentRequest,
} from "#src/lib/paymentMethods.ts";
import type { PaymentMethodType } from "#src/models/paymentMethod.ts";
import { PaymentMethodIcon } from "#src/components/PaymentMethodIcon.tsx";
import { useCopyPaymentDetails } from "#src/hooks/useCopyPaymentDetails.ts";

export function PaymentMethodItem({
  type,
  details,
  request,
}: {
  type: PaymentMethodType;
  details: string;
  request: PaymentRequest;
}) {
  const { t } = useLingui();
  const methodName = t(paymentMethodLabels[type]);
  const href = getPaymentRequestLink(type, details, request);
  const displayDetails = getPaymentHandle(type, details) ?? details;
  const copyDetails = useCopyPaymentDetails(displayDetails);
  const descriptionId = useId();
  const showInstructions = !href && type !== "bizum";

  const description = href
    ? t({ message: `Tap to open ${methodName} and pay.` })
    : type === "bizum"
      ? t`Tap to copy the phone number and pay through Bizum using your bank app.`
      : type === "bank-transfer"
        ? t`Use these bank details to make a transfer.`
        : t`Follow these instructions to arrange payment.`;

  const valueId = `${descriptionId}-value`;
  const keyboardHintId = `${descriptionId}-keyboard`;
  const describedBy = `${valueId} ${descriptionId} ${keyboardHintId}`;

  function copyWithKeyboard(event: KeyboardEvent<HTMLElement>) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "c") {
      if (event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false) return;
      event.preventDefault();
      void copyDetails();
    }
  }

  const content = (
    <>
      <span className="shrink-0 text-neutral-600 dark:text-neutral-400">
        <PaymentMethodIcon type={type} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{methodName}</span>
        <span
          id={valueId}
          className={`mt-0.5 block text-sm wrap-anywhere text-neutral-600 dark:text-neutral-400 ${showInstructions ? "whitespace-pre-wrap select-text" : ""}`}
        >
          {displayDetails}
        </span>
        <span id={descriptionId} className="sr-only">
          {description}
        </span>
        <span id={keyboardHintId} className="sr-only">
          <Trans>On a keyboard, press Ctrl+C or Command+C to copy.</Trans>
        </span>
      </span>
      {href && <Icon icon="lucide.arrow-up-right" width={18} height={18} />}
      {type === "bizum" && <Icon icon="lucide.copy" width={20} height={20} />}
    </>
  );

  const rowClassName =
    "flex min-w-0 flex-1 touch-pan-y items-center gap-3 rounded-[inherit] ps-4 pe-2 py-3 text-left select-none [-webkit-touch-callout:none]";

  const longPressDescription = t`Hold to copy payment details`;

  return (
    <section
      aria-label={methodName}
      className="flex items-center pe-2 first:rounded-t-3xl last:rounded-b-3xl"
    >
      {href && isExternalHref(href) ? (
        // Copying on release keeps clipboard access inside the gesture on touch browsers.
        <RowLink
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onPress={() => trackEvent("payment_link_requested")}
          onLongPressRelease={() => void copyDetails()}
          longPressDescription={longPressDescription}
          onKeyDown={copyWithKeyboard}
          aria-label={t({ message: `Open ${methodName}` })}
          aria-describedby={describedBy}
          className={rowClassName}
        >
          {content}
        </RowLink>
      ) : (
        <RowButton
          onPress={(event) => {
            if (
              type === "bizum" ||
              event.pointerType === "keyboard" ||
              event.pointerType === "virtual"
            ) {
              void copyDetails();
            }
          }}
          onLongPressRelease={() => void copyDetails()}
          longPressDescription={longPressDescription}
          onKeyDown={copyWithKeyboard}
          aria-label={type === "bizum" ? t`Copy ${methodName} details` : methodName}
          aria-describedby={describedBy}
          className={rowClassName}
        >
          {content}
        </RowButton>
      )}
      {type !== "bizum" && (
        <IconButton
          className="size-11 shrink-0"
          icon="lucide.copy"
          iconClassName="size-5"
          aria-label={t`Copy ${methodName} details`}
          onPress={() => void copyDetails()}
        />
      )}
    </section>
  );
}
