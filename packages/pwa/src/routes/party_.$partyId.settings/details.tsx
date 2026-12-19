import { playSound } from "@trizum/ui/sounds";
import { partySettingsParent } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useRouter } from "@trizum/router";
import { Suspense, useEffect, useId, useRef } from "react";
import { toast } from "sonner";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { useParty } from "#src/hooks/useParty.js";
import { DEFAULT_PARTY_SYMBOL } from "#src/models/party.js";
import { IconButton } from "@trizum/ui/IconButton";
import { PartySettingsDetailsFields } from "./-components/PartySettingsDetailsFields.js";
import { PartySettingsHeader } from "./-components/PartySettingsHeader.js";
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

  const form = useForm({
    defaultValues: {
      name: party.name,
      symbol: party.symbol || DEFAULT_PARTY_SYMBOL,
      description: party.description,
    } satisfies PartyDetailsFormValues,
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
        await updateDetails(value);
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
      playSound("success");
      toast.success(t`Party details saved!`);
      returnToSettings();
    },
  });

  return (
    <div className="flex min-h-full flex-col">
      <PartySettingsHeader
        title={<Trans>Party details</Trans>}
        submitButton={
          <form.Subscribe
            selector={(state) => [state.canSubmit, state.isSubmitting, state.isDirty]}
          >
            {([canSubmit, isSubmitting, isDirty]) =>
              isSubmitting || (canSubmit && isDirty) ? (
                <Suspense fallback={null}>
                  <IconButton
                    icon="lucide.check"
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
        }
      />

      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="container mt-4 flex flex-col gap-6 px-4"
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
