import { Trans, useLingui } from "@lingui/react/macro";
import { ItemActions, ItemActionsSpace, type ItemAction } from "@trizum/ui/ItemActions";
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
      <span className="mt-1 w-5 shrink-0 text-neutral-600 dark:text-neutral-400">
        <PaymentMethodIcon type={type} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        {/* Only the name sits beside the actions button; the lines below use the full width. */}
        <ItemActionsSpace as="span" className="block text-lg font-semibold">
          {methodName}
        </ItemActionsSpace>
        <span
          id={valueId}
          className={`mt-1 block text-base text-neutral-950 dark:text-neutral-50 ${showInstructions ? "wrap-anywhere whitespace-pre-wrap select-text" : "truncate"}`}
        >
          {displayDetails}
        </span>
        <span
          id={descriptionId}
          className="mt-1 block text-sm text-neutral-600 dark:text-neutral-400"
        >
          {description}
        </span>
        <span id={keyboardHintId} className="sr-only">
          <Trans>On a keyboard, press Ctrl+C or Command+C to copy.</Trans>
        </span>
      </span>
    </>
  );

  const rowClassName =
    "flex min-w-0 touch-pan-y items-start gap-3 rounded-[inherit] px-4 py-3 select-none [-webkit-touch-callout:none]";

  const longPressDescription = t`Hold to copy payment details`;

  // Holding copies on touch; these give mouse and keyboard users the same reach.
  const actions: ItemAction[] = [
    {
      key: "copy",
      icon: "lucide.copy",
      label: t`Copy details`,
      onAction: () => void copyDetails(),
    },
    ...(href
      ? [
          {
            key: "open",
            icon: "lucide.arrow-up-right" as const,
            label: t({ message: `Open ${methodName}` }),
            onAction: () => {
              trackEvent("payment_link_requested");
              window.open(href, "_blank", "noopener,noreferrer");
            },
          },
        ]
      : []),
  ];

  return (
    <section
      aria-label={methodName}
      // The row draws its own focus ring, and only for keyboard focus.
      className="first:rounded-t-3xl last:rounded-b-3xl"
    >
      <ItemActions
        actions={actions}
        label={t({ message: `${methodName} actions` })}
        title={methodName}
        longPressDescription={longPressDescription}
        placement="row-start"
        clearance="marked"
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
            sound={false}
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
            aria-label={t({ message: `Copy ${methodName} details` })}
            aria-describedby={describedBy}
            className={rowClassName}
          >
            {content}
          </RowButton>
        )}
      </ItemActions>
    </section>
  );
}
