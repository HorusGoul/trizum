import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import {
  ModalSheet,
  ModalSheetAction,
  ModalSheetActions,
  ModalSheetContent,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { Menu, MenuItem } from "@trizum/ui/Menu";
import { Popover } from "@trizum/ui/Popover";
import { useMediaQuery } from "@trizum/ui/useMediaQuery";
import { useRef, useState } from "react";
import { MenuTrigger } from "react-aria-components";
import { paymentMethodLabels } from "#src/lib/paymentMethods.ts";
import {
  paymentMethodTypes,
  type PaymentMethods,
  type PaymentMethodType,
} from "#src/models/paymentMethod.ts";
import { PaymentMethodIcon } from "./PaymentMethodIcon.tsx";
import { paymentMethodIcons } from "#src/lib/paymentMethodIcons.ts";
import { PaymentMethodEditorRow } from "./PaymentMethodEditorRow.tsx";
import { PaymentMethodPopoverContent } from "./PaymentMethodPopoverContent.tsx";

export function PaymentMethodsEditor({
  value,
  onChange,
}: {
  value: PaymentMethods;
  onChange: (value: PaymentMethods) => void;
}) {
  const { t } = useLingui();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const pendingMethod = useRef<PaymentMethodType | null>(null);
  const available = paymentMethodTypes.filter((type) => value[type] === undefined);
  const hasMethods = available.length < paymentMethodTypes.length;

  const addButtonClassName = "min-h-11 w-auto self-start gap-2 px-4 font-medium";

  function addMethod(type: PaymentMethodType) {
    pendingMethod.current = type;
    setIsPickerOpen(false);
  }

  function finishAddingMethod() {
    const type = pendingMethod.current;

    if (type) {
      pendingMethod.current = null;
      onChange({ ...value, [type]: "" });
    }
  }

  const options = available.map((type) => {
    const methodName = t(paymentMethodLabels[type]);

    return (
      <MenuItem key={type} id={type} textValue={methodName} onAction={() => addMethod(type)}>
        <span className="flex items-center gap-3">
          <PaymentMethodIcon type={type} size={20} />
          {methodName}
        </span>
      </MenuItem>
    );
  });

  return (
    <section className="flex flex-col gap-4">
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        <Trans>
          Your payment details are shared with people in your groups to help them settle debts with
          you.
        </Trans>
      </p>
      {hasMethods ? (
        <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
          {paymentMethodTypes.map((type) => {
            const details = value[type];

            return details === undefined ? null : (
              <PaymentMethodEditorRow
                key={type}
                type={type}
                details={details}
                onChange={(details) => onChange({ ...value, [type]: details })}
                onRemove={() => {
                  const remaining = { ...value };
                  delete remaining[type];
                  onChange(remaining);
                }}
              />
            );
          })}
        </div>
      ) : (
        <div>
          <h2 className="mb-3 text-lg font-semibold tracking-tight">
            <Trans>How would you like to get paid?</Trans>
          </h2>
          <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
            {available.map((type) => (
              <ModalSheetAction
                key={type}
                className="not-dark:rounded-none"
                icon={paymentMethodIcons[type]}
                onPress={() => onChange({ ...value, [type]: "" })}
              >
                {t(paymentMethodLabels[type])}
              </ModalSheetAction>
            ))}
          </div>
        </div>
      )}
      {hasMethods && available.length > 0 ? (
        isDesktop ? (
          <MenuTrigger isOpen={isPickerOpen} onOpenChange={setIsPickerOpen}>
            <Button color="neutral" className={addButtonClassName}>
              <Icon icon="lucide.plus" width={18} height={18} />
              <Trans>Add a way to get paid</Trans>
            </Button>
            <Popover placement="bottom start">
              <PaymentMethodPopoverContent onClose={finishAddingMethod}>
                <Menu aria-label={t`Ways to get paid`}>{options}</Menu>
              </PaymentMethodPopoverContent>
            </Popover>
          </MenuTrigger>
        ) : (
          <>
            <Button
              color="neutral"
              className={addButtonClassName}
              onPress={() => setIsPickerOpen(true)}
            >
              <Icon icon="lucide.plus" width={18} height={18} />
              <Trans>Add a way to get paid</Trans>
            </Button>
            <ModalSheet
              isOpen={isPickerOpen}
              onOpenChange={setIsPickerOpen}
              onCloseEnd={finishAddingMethod}
            >
              <ModalSheetHeader>
                <ModalSheetSection>
                  <ModalSheetTitle>
                    <Trans>Add a way to get paid</Trans>
                  </ModalSheetTitle>
                </ModalSheetSection>
              </ModalSheetHeader>
              <ModalSheetContent>
                <ModalSheetActions>
                  {available.map((type) => (
                    <ModalSheetAction
                      key={type}
                      icon={paymentMethodIcons[type]}
                      onPress={() => addMethod(type)}
                    >
                      {t(paymentMethodLabels[type])}
                    </ModalSheetAction>
                  ))}
                </ModalSheetActions>
              </ModalSheetContent>
            </ModalSheet>
          </>
        )
      ) : null}
    </section>
  );
}
