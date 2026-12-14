import { partySettingsParent } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useForm } from "@tanstack/react-form";
import { createFileRoute } from "@trizum/router";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { useParty } from "#src/hooks/useParty.js";
import { IconButton } from "@trizum/ui/IconButton";
import {
  createEmptyFriendRow,
  getFriendError,
  getFriendInput,
  splitFriendRows,
} from "#src/components/FriendRows.tsx";
import { PartyParticipantsField } from "./-components/PartyParticipantsField.js";
import { PartySettingsHeader } from "./-components/PartySettingsHeader.js";
import {
  getParticipantChanges,
  toPartyParticipantRecord,
  trackUntouchedParticipants,
} from "./-components/toPartyParticipantRecord.js";
import type { PartyParticipantsFormValues } from "./-components/types.js";

export const Route = createFileRoute("/party_/$partyId/settings/participants")({
  parent: partySettingsParent,
  component: PartyParticipantSettings,
});

function PartyParticipantSettings() {
  const { partyId } = Route.useParams();
  const { party, updateParticipants } = useParty(partyId);

  const returnToSettings = useBackNavigation();

  const formId = useId();
  const [emptyFriend] = useState(createEmptyFriendRow);

  const defaultValues: PartyParticipantsFormValues = {
    participants: Object.values(party.participants),
    friends: [emptyFriend],
  };

  // What the user's edits started from, so saving writes only the rows they changed.
  const baselineRef = useRef<PartyParticipantsFormValues["participants"]>(
    defaultValues.participants,
  );

  const form = useForm({
    defaultValues,
    onSubmitInvalid: ({ value }) => {
      const invalid = value.friends.find((row) => getFriendError(row) !== null);

      // A newly split row needs to render before it can receive focus.
      if (invalid) window.requestAnimationFrame(() => getFriendInput(invalid.id)?.focus());
    },
    onSubmit: async ({ value }) => {
      const changes = getParticipantChanges(baselineRef.current, value);

      await updateParticipants(changes);
      trackEvent("party_participants_updated");

      const participants = toPartyParticipantRecord([...value.participants, ...changes.added]);

      baselineRef.current = Object.values(participants);
      form.reset({ participants: baselineRef.current, friends: [createEmptyFriendRow()] });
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

  function submitParticipants() {
    if (form.state.isSubmitting) return;

    // An IME may have committed several names together just before Save.
    form.setFieldValue("friends", splitFriendRows(form.getFieldValue("friends")));
    void form.handleSubmit();
  }

  return (
    <div className="flex min-h-full flex-col">
      <PartySettingsHeader
        title={<Trans>Participants</Trans>}
        submitButton={
          <form.Subscribe
            selector={(state) => [
              state.canSubmit,
              state.isSubmitting,
              state.values.friends.some(({ name }) => name.trim()) ||
                Object.entries(state.fieldMeta).some(
                  ([key, meta]) => key !== "friends" && meta?.isDirty,
                ),
            ]}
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
          submitParticipants();
        }}
        className="container mt-4 flex flex-col px-4"
      >
        <form.Subscribe selector={(state) => [state.isSubmitting, state.submissionAttempts > 0]}>
          {([isSubmitting, showErrors]) => (
            <PartyParticipantsField form={form} isDisabled={isSubmitting} showErrors={showErrors} />
          )}
        </form.Subscribe>
      </form>
    </div>
  );
}
