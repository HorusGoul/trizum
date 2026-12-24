import { ProfileGroup } from "#src/components/profile/ProfileLayout.tsx";
import { useLingui } from "@lingui/react/macro";
import { FriendRows, getFriendError } from "#src/components/FriendRows.tsx";
import type { AppFormApi } from "#src/lib/reactFormTypes.ts";
import { PartyParticipantRow } from "./PartyParticipantRow.js";
import { toggleParticipantArchived } from "./toggleParticipantArchived.js";
import type { PartyParticipantsFormValues } from "./types.js";

export function PartyParticipantsField({
  form,
  isDisabled,
  showErrors,
}: {
  form: AppFormApi<PartyParticipantsFormValues>;
  isDisabled: boolean;
  showErrors: boolean;
}) {
  const { t } = useLingui();

  return (
    <form.Field
      name="participants"
      validators={{
        onChangeListenTo: ["friends"],
        onChange: ({ value }) => {
          if (
            !value.some((participant) => !participant.isArchived) &&
            !form.getFieldValue("friends").some(({ name }) => name.trim())
          ) {
            return t`At least one participant is required`;
          }
        },
      }}
    >
      {(field) => {
        const active = [];
        const archived = [];

        for (const [index, participant] of field.state.value.entries()) {
          const row = (
            <PartyParticipantRow
              key={participant.id}
              form={form}
              index={index}
              isDisabled={isDisabled}
              participant={participant}
              onArchiveToggle={() => {
                field.setValue((values) => toggleParticipantArchived(values, participant));
              }}
            />
          );

          if (participant.isArchived) archived.push(row);
          else active.push(row);
        }

        return (
          <div className="flex flex-col gap-5">
            <div className="surface overflow-hidden rounded-3xl">
              <form.Field
                name="friends"
                validators={{
                  onSubmit: ({ value }) => value.map(getFriendError).find(Boolean),
                }}
              >
                {(friends) => (
                  <FriendRows
                    reuseClearedRow
                    rows={friends.state.value}
                    onChange={friends.handleChange}
                    isDisabled={isDisabled}
                    showErrors={showErrors}
                  />
                )}
              </form.Field>
            </div>

            {active.length > 0 && <ProfileGroup title={t`Active`}>{active}</ProfileGroup>}
            {field.state.meta.errors.length > 0 ? (
              <span role="alert" className="text-danger-500 text-sm font-medium">
                {field.state.meta.errors.join(", ")}
              </span>
            ) : null}

            {archived.length > 0 ? (
              <ProfileGroup title={t`Archived participants`}>{archived}</ProfileGroup>
            ) : null}
          </div>
        );
      }}
    </form.Field>
  );
}
