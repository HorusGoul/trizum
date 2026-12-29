import { trackUntouchedValues } from "./-components/trackUntouchedValues.ts";
import { partySettingsParent } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useRouter } from "@trizum/router";
import { Suspense, useEffect, useId, useRef } from "react";
import { toast } from "sonner";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { useParty } from "#src/hooks/useParty.js";
import { DEFAULT_PARTY_SYMBOL } from "#src/models/party.js";
import { IconButton } from "@trizum/ui/IconButton";
import { PartySettingsDetailsFields } from "./-components/PartySettingsDetailsFields.js";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import type { PartyDetailsFormValues } from "./-components/types.js";

export const Route = createFileRoute("/party_/$partyId/settings/details")({
  parent: partySettingsParent,
  component: PartyDetailsSettings,
});

function PartyDetailsSettings() {
  const { partyId } = Route.useParams();
  const router = useRouter();
  const { party, updateDetails } = useParty(partyId);

  const returnToSettings = useBackNavigation();

  const formId = useId();
  // Finish persistence after departure, but discard this form's completion UI.
  const cancelSaveCompletion = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelSaveCompletion.current?.(), []);

  const defaultValues = {
    name: party.name,
    symbol: party.symbol || DEFAULT_PARTY_SYMBOL,
    description: party.description,
  } satisfies PartyDetailsFormValues;

  const baseline = useRef(defaultValues);

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      let canCompleteHere = true;

      const unsubscribe = router.history.subscribe(() => {
        canCompleteHere = false;
      });

      const cancelCompletion = () => {
        canCompleteHere = false;
        unsubscribe();
      };

      cancelSaveCompletion.current = cancelCompletion;
      let didSave = false;

      try {
        await updateDetails(value, baseline.current, () => {
          // A failed flush leaves the edit in memory. Compare retries with
          // that draft so reverting a field counts as a change.
          baseline.current = value;
        });
        didSave = true;
      } catch {
        if (canCompleteHere) toast.error(t`Could not save party details. Please try again.`);
      }

      const shouldCompleteHere = canCompleteHere;
      cancelCompletion();

      if (cancelSaveCompletion.current === cancelCompletion) {
        cancelSaveCompletion.current = undefined;
      }

      if (!didSave) return;
      trackEvent("party_details_updated");

      if (!shouldCompleteHere) return;
      form.reset(value);
      toast.success(t`Party details saved!`);
      returnToSettings();
    },
  });

  useEffect(
    () =>
      trackUntouchedValues(form, (values) => {
        baseline.current = values;
      }),
    [form],
  );

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Party details`}>
        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting, state.isDirty]}>
          {([canSubmit, isSubmitting, isDirty]) =>
            isSubmitting || (canSubmit && isDirty) ? (
              <Suspense fallback={null}>
                <IconButton
                  icon="lucide.check"
                  className="size-12 shrink-0"
                  aria-label={isSubmitting ? t`Submitting...` : t`Save`}
                  color="accent"
                  type="submit"
                  form={formId}
                  isPending={isSubmitting}
                />
              </Suspense>
            ) : null
          }
        </form.Subscribe>
      </ScreenHeader>

      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-5 pt-1"
      >
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <fieldset disabled={isSubmitting} className="contents">
              <PartySettingsDetailsFields form={form} currency={party.currency} />
            </fieldset>
          )}
        </form.Subscribe>
      </form>
    </div>
  );
}
