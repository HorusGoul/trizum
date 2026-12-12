import { partySettingsParent } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useForm } from "@tanstack/react-form";
import { createFileRoute } from "@trizum/router";
import { Suspense, useEffect, useId, useRef } from "react";
import { toast } from "sonner";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { useParty } from "#src/hooks/useParty.js";
import { IconButton } from "@trizum/ui/IconButton";
import { NewPartyParticipantInput } from "./-components/NewPartyParticipantInput.js";
import { PartyParticipantsField } from "./-components/PartyParticipantsField.js";
import { PartySettingsHeader } from "./-components/PartySettingsHeader.js";
import {
  getParticipantChanges,
  toPartyParticipantRecord,
  trackUntouchedParticipants,
} from "./-components/toPartyParticipantRecord.js";
import type {
  AddPartyParticipantFormValues,
  PartyParticipantsFormValues,
} from "./-components/types.js";

export const Route = createFileRoute("/party_/$partyId/settings/participants")({
  parent: partySettingsParent,
  component: PartyParticipantSettings,
});

function PartyParticipantSettings() {
  const { partyId } = Route.useParams();
  const { party, updateParticipants } = useParty(partyId);

  const returnToSettings = useBackNavigation();

  const formId = useId();

  const defaultValues: PartyParticipantsFormValues = {
    participants: Object.values(party.participants),
  };

  // What the user's edits started from, so saving writes only the rows they changed.
  const baselineRef = useRef<PartyParticipantsFormValues["participants"]>(
    defaultValues.participants,
  );

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      const participants = toPartyParticipantRecord(value.participants);

      await updateParticipants(getParticipantChanges(baselineRef.current, value.participants));
      trackEvent("party_participants_updated");
      baselineRef.current = Object.values(participants);
      form.reset({ participants: Object.values(participants) });
      toast.success(t`Participants saved!`);
      returnToSettings();
    },
  });

  // Until the user edits, the form keeps refreshing from synced participants, and the
  // baseline must follow it: a rename synced as Bob -> Robert, then renamed back to Bob by the
  // user, is a change.
  useEffect(
    () =>
      trackUntouchedParticipants(form, (participants) => {
        baselineRef.current = participants;
      }),
    [form],
  );

  const addParticipantForm = useForm({
    defaultValues: {
      newParticipantName: "",
    } satisfies AddPartyParticipantFormValues,
  });

  function addNewParticipant() {
    void addParticipantForm.validateField("newParticipantName", "submit");

    const meta = addParticipantForm.getFieldMeta("newParticipantName");
    const errorCount = meta?.errors?.length ?? 0;

    if (errorCount) {
      return;
    }

    const newParticipantName = addParticipantForm.getFieldValue("newParticipantName");

    form.pushFieldValue("participants", {
      id: crypto.randomUUID(),
      name: newParticipantName,
      __isNew: true,
    });

    addParticipantForm.setFieldValue("newParticipantName", "");
  }

  return (
    <div className="flex min-h-full flex-col">
      <PartySettingsHeader
        title={<Trans>Participants</Trans>}
        submitButton={
          <form.Subscribe
            selector={(state) => [state.canSubmit, state.isSubmitting, state.isDirty]}
          >
            {([canSubmit, isSubmitting, isDirty]) =>
              canSubmit && isDirty ? (
                <Suspense fallback={null}>
                  <IconButton
                    icon="lucide.check"
                    aria-label={isSubmitting ? t`Submitting...` : t`Save`}
                    color="accent"
                    type="submit"
                    form={formId}
                    isDisabled={isSubmitting}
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
        className="container mt-4 flex flex-col px-4"
      >
        <PartyParticipantsField form={form}>
          <NewPartyParticipantInput
            addNewParticipant={addNewParticipant}
            addParticipantForm={addParticipantForm}
          />
        </PartyParticipantsField>
      </form>
    </div>
  );
}
