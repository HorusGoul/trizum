import { Trans, useLingui } from "@lingui/react/macro";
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
          <div className="flex flex-col gap-4 pb-16">
            <section className="surface overflow-hidden rounded-3xl">
              <p className="px-4 pt-4 pb-2 text-sm text-neutral-600 dark:text-neutral-400">
                <Trans>Manage the participants list. Existing members can only be archived.</Trans>
              </p>
              <div className="divide-y divide-neutral-950/5 dark:divide-white/10">
                {active}
                <form.Field
                  name="friends"
                  validators={{
                    onSubmit: ({ value }) => value.map(getFriendError).find(Boolean),
                  }}
                >
                  {(friends) => (
                    <FriendRows
                      rows={friends.state.value}
                      onChange={friends.handleChange}
                      isDisabled={isDisabled}
                      showErrors={showErrors}
                    />
                  )}
                </form.Field>
              </div>
            </section>

            {field.state.meta.errors.length > 0 ? (
              <span role="alert" className="text-danger-500 text-sm font-medium">
                {field.state.meta.errors.join(", ")}
              </span>
            ) : null}

            {archived.length > 0 ? (
              <section className="surface overflow-hidden rounded-3xl pb-2">
                <h2 className="px-4 pt-4 pb-2 text-lg font-semibold text-neutral-950 dark:text-neutral-50">
                  <Trans>Archived participants</Trans>
                </h2>
                <div className="divide-y divide-neutral-950/5 dark:divide-white/10">{archived}</div>
              </section>
            ) : null}
          </div>
        );
      }}
    </form.Field>
  );
}
