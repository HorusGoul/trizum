import { useLingui } from "@lingui/react/macro";
import { IconButton } from "@trizum/ui/IconButton";
import { FieldError } from "@trizum/ui/fields/Field";
import { Input, TextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useId } from "react";
import { framelessInput } from "#src/components/FriendRows.tsx";
import { InitialAvatar } from "#src/components/InitialAvatar.tsx";
import type { AppFormApi } from "#src/lib/reactFormTypes.ts";
import { validatePartyParticipantName } from "#src/lib/validation.js";
import type { PartyParticipant } from "#src/models/party.js";
import { ArchiveBalanceNotice } from "./ArchiveBalanceNotice.js";
import type { PartyParticipantsFormValues } from "./types.js";

export function PartyParticipantRow({
  form,
  index,
  isDisabled,
  onArchiveToggle,
  participant,
}: {
  form: AppFormApi<PartyParticipantsFormValues>;
  index: number;
  isDisabled: boolean;
  onArchiveToggle: () => void;
  participant: PartyParticipant;
}) {
  const { t } = useLingui();
  const nameId = useId();

  return (
    <div>
      <form.Field
        name={`participants[${index}].name`}
        validators={{
          onChange: ({ value }) => validatePartyParticipantName(value),
        }}
      >
        {(field) => (
          <TextField
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            aria-label={t`Participant name`}
            autoComplete="off"
            isInvalid={field.state.meta.isTouched && field.state.meta.errors.length > 0}
            isDisabled={isDisabled || participant.isArchived}
            className="flex flex-col gap-1 py-1.5 pr-2 pl-4"
          >
            <div className="flex min-h-10 items-center gap-3">
              <InitialAvatar
                name={field.state.value}
                className="pointer-events-none size-9 text-sm"
              />
              <Input
                className={cn(
                  framelessInput,
                  "min-w-0 flex-1 scroll-mt-6 scroll-mb-32 py-1.5 text-base text-neutral-950 dark:text-neutral-50",
                )}
              />
              <span id={nameId} hidden>
                {field.state.value}
              </span>
              <IconButton
                icon={participant.isArchived ? "lucide.archive-restore" : "lucide.archive"}
                aria-describedby={nameId}
                aria-label={participant.isArchived ? t`Restore` : t`Archive`}
                onPress={onArchiveToggle}
                className="size-11 shrink-0 text-neutral-500 dark:text-neutral-400"
                iconClassName="size-5"
                slot={null}
                isDisabled={isDisabled}
              />
            </div>
            <FieldError className="pl-12">{field.state.meta.errors.join(", ")}</FieldError>
          </TextField>
        )}
      </form.Field>

      {participant.isArchived ? (
        <div className="px-4 pb-3 empty:hidden">
          <ArchiveBalanceNotice participant={participant} />
        </div>
      ) : null}
    </div>
  );
}
