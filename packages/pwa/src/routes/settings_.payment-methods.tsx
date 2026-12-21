import { t } from "@lingui/core/macro";
import { createFileRoute } from "@trizum/router";
import { IconButton } from "@trizum/ui/IconButton";
import { useId, useState } from "react";
import { showSettingsSaved } from "#src/lib/settingsFeedback.ts";
import { PaymentMethodsEditor } from "#src/components/PaymentMethodsEditor.tsx";
import { ProfileScreen } from "#src/components/profile/ProfileLayout.tsx";
import { useBackNavigation } from "#src/hooks/useBackNavigation.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import {
  getPaymentMethods,
  normalizePaymentMethods,
  validatePaymentMethod,
} from "#src/lib/paymentMethods.ts";
import { parentAt } from "#src/lib/routeParents.ts";
import { paymentMethodTypes, type PaymentMethods } from "#src/models/paymentMethod.ts";

export const Route = createFileRoute("/settings_/payment-methods")({
  parent: parentAt("/settings"),
  component: PaymentSettings,
});

function PaymentSettings() {
  const { partyList, updateSettings } = usePartyList();
  const goBack = useBackNavigation();
  const formId = useId();
  const [draft, setDraft] = useState<PaymentMethods | null>(null);
  const methods = draft ?? getPaymentMethods(partyList);

  const canSave =
    draft && !paymentMethodTypes.some((type) => validatePaymentMethod(type, methods[type] ?? ""));

  return (
    <ProfileScreen
      title={t`Payment methods`}
      action={
        canSave ? (
          <IconButton
            icon="lucide.check"
            aria-label={t`Save`}
            className="text-accent-600 dark:text-accent-400 size-12"
            type="submit"
            form={formId}
          />
        ) : null
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();

          if (!canSave) return;
          const paymentMethods = normalizePaymentMethods(methods);
          updateSettings({ paymentMethods, phone: paymentMethods.bizum ?? "" });
          showSettingsSaved();
          goBack();
        }}
      >
        <PaymentMethodsEditor value={methods} onChange={setDraft} />
      </form>
    </ProfileScreen>
  );
}
