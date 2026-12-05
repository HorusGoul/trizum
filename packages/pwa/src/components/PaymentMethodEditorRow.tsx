import { Trans, useLingui } from "@lingui/react/macro";
import { ItemActions, ItemActionsSpace, type ItemAction } from "@trizum/ui/ItemActions";
import { RowButton } from "@trizum/ui/RowButton";
import { Input, TextArea, TextField } from "@trizum/ui/fields/TextField";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Text } from "react-aria-components";
import { useCopyPaymentDetails } from "#src/hooks/useCopyPaymentDetails.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import {
  getPaymentLink,
  paymentMethodDescriptions,
  paymentMethodLabels,
  paymentMethodPlaceholders,
  validatePaymentMethod,
} from "#src/lib/paymentMethods.ts";
import type { PaymentMethodType } from "#src/models/paymentMethod.ts";
import { PaymentMethodIcon } from "./PaymentMethodIcon.tsx";

export function PaymentMethodEditorRow({
  type,
  details,
  onChange,
  onRemove,
}: {
  type: PaymentMethodType;
  details: string;
  onChange: (details: string) => void;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const [isOpen, setIsOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(!details);
  const editAfterClose = useRef(false);
  const fieldRef = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  const hintId = useId();
  const errorId = useId();

  const methodName = t(paymentMethodLabels[type]);
  const editLabel = t({ message: `Edit ${methodName}` });
  const href = getPaymentLink(type, details);
  const copyDetails = useCopyPaymentDetails(details);
  const error = isEditing ? null : validatePaymentMethod(type, details);

  const fieldClassName =
    "min-h-12 w-full border-0 bg-transparent px-0 py-3 text-base font-medium shadow-none outline-none placeholder:font-normal placeholder:italic placeholder:text-neutral-400 dark:bg-transparent dark:placeholder:text-neutral-500 data-[focused]:ring-0 data-[focused]:ring-offset-0";

  const hintClassName =
    "text-neutral-600 dark:text-neutral-400 sr-only text-xs md:not-sr-only md:block md:pb-3";

  const serviceLabel = (
    <span className="flex min-h-12 w-5 shrink-0 items-center justify-center self-start text-neutral-700 md:w-28 md:justify-start md:gap-2 dark:text-neutral-200">
      <PaymentMethodIcon type={type} size={20} />
      <span className="hidden text-sm font-medium md:block">{methodName}</span>
    </span>
  );

  useLayoutEffect(() => {
    if (isEditing) {
      fieldRef.current
        ?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")
        ?.focus();
    }
  }, [isEditing]);

  function finishClosingActions() {
    // Focus can only move into the field once the menu or sheet has let go of it.
    if (editAfterClose.current) {
      editAfterClose.current = false;
      setIsEditing(true);
    }
  }

  const actions: ItemAction[] = [
    {
      key: "edit",
      icon: "lucide.pencil",
      label: t`Edit`,
      onAction: () => {
        editAfterClose.current = true;
      },
    },
    ...(href
      ? [
          {
            key: "preview",
            icon: "lucide.arrow-up-right" as const,
            label: t`Preview payment link`,
            onAction: () => {
              trackEvent("payment_link_requested");
              window.open(href, "_blank", "noopener,noreferrer");
            },
          },
        ]
      : []),
    {
      key: "copy",
      icon: "lucide.copy",
      label: t`Copy details`,
      isDisabled: !details.trim(),
      onAction: () => void copyDetails(),
    },
    {
      key: "remove",
      icon: "lucide.trash-2",
      label: t`Remove payment method`,
      tone: "danger",
      onAction: onRemove,
    },
  ];

  return (
    <ItemActions
      actions={actions}
      label={t({ message: `More ${methodName} actions` })}
      title={methodName}
      longPressDescription={t`Hold for payment method actions`}
      placement="row-start"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      onCloseEnd={finishClosingActions}
      // The ring marks the field being edited; a row that is only pressed draws its own, for keyboard focus.
      className="has-[input:focus,textarea:focus]:ring-accent-500 dark:has-[input:focus,textarea:focus]:ring-accent-400 first:rounded-t-3xl last:rounded-b-3xl has-[input:focus,textarea:focus]:z-10 has-[input:focus,textarea:focus]:ring-2 has-[input:focus,textarea:focus]:ring-inset"
    >
      {isEditing ? (
        <ItemActionsSpace className="flex items-start gap-3 px-4">
          {serviceLabel}
          <TextField
            ref={fieldRef}
            aria-label={methodName}
            name={`paymentMethods.${type}`}
            value={details}
            onChange={onChange}
            onBlur={() => setIsEditing(false)}
            maxLength={type === "bizum" ? 20 : 1000}
            className="min-w-0 flex-1"
          >
            {type === "other" || type === "bank-transfer" ? (
              <TextArea
                rows={1}
                placeholder={t(paymentMethodPlaceholders[type])}
                autoCapitalize="none"
                autoCorrect="off"
                className={`${fieldClassName} field-sizing-content max-h-40 resize-y`}
              />
            ) : (
              <Input
                type={type === "bizum" ? "tel" : "text"}
                placeholder={t(paymentMethodPlaceholders[type])}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={fieldClassName}
              />
            )}
            <Text slot="description" className={hintClassName}>
              {t(paymentMethodDescriptions[type])}
            </Text>
          </TextField>
        </ItemActionsSpace>
      ) : (
        <RowButton
          onPress={() => (details.trim() ? setIsOpen(true) : setIsEditing(true))}
          aria-label={details.trim() ? t({ message: `${methodName} actions` }) : editLabel}
          aria-describedby={[detailsId, hintId, error ? errorId : null].filter(Boolean).join(" ")}
          className="flex touch-pan-y items-start gap-3 rounded-[inherit] px-4 select-none [-webkit-touch-callout:none]"
        >
          {serviceLabel}
          <span className="min-w-0 flex-1">
            <span
              id={detailsId}
              className={`block min-h-12 truncate py-3 text-base ${details.trim() ? "font-medium" : "text-neutral-400 italic dark:text-neutral-500"}`}
            >
              {details.trim() ? details : t(paymentMethodPlaceholders[type])}
            </span>
            <span id={hintId} className={hintClassName}>
              {t(paymentMethodDescriptions[type])}
            </span>
            {error ? (
              <span id={errorId} className="text-danger-500 block pb-2 text-sm font-medium">
                {error}
              </span>
            ) : null}
          </span>
        </RowButton>
      )}
    </ItemActions>
  );
}
