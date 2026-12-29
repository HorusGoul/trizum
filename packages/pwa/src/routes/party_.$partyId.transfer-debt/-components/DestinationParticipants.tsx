import { t } from "@lingui/core/macro";
import { NamesakeDetails } from "#src/components/ConfirmNamesake.tsx";
import { DestinationList } from "./DestinationList.js";
import { Icon } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { TransferParticipantAvatar } from "./TransferParticipantAvatar.js";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import type { DestinationPartyOption } from "./types.js";

export function DestinationParticipants({
  option,
  onSelect,
}: {
  option: DestinationPartyOption;
  onSelect: (participantId: string) => void;
}) {
  const {
    entry: { party },
    otherParticipants,
    exactMatchParticipant,
    recommendedParticipants,
  } = option;

  const duplicates = getDuplicateParticipantNumbers(Object.values(party.participants));

  const suggested = (
    exactMatchParticipant ? [exactMatchParticipant] : recommendedParticipants
  ).filter(({ id }) => !duplicates.has(id));

  return (
    <DestinationList
      items={otherParticipants}
      suggested={suggested}
      otherHeading={t`Other participants`}
    >
      {(participant) => (
        <RowButton
          key={participant.id}
          className="flex items-center gap-3 px-4 py-3"
          onPress={() => onSelect(participant.id)}
        >
          <TransferParticipantAvatar
            participant={participant}
            className="size-9 shrink-0 text-xs"
          />
          <span className="min-w-0 flex-1 text-base font-medium wrap-anywhere text-neutral-950 dark:text-neutral-50">
            {participant.name}
            <NamesakeDetails
              party={party}
              participantId={participant.id}
              option={duplicates.get(participant.id)}
            />
          </span>
          <Icon icon="lucide.chevron-right" className="size-5 shrink-0 text-neutral-500" />
        </RowButton>
      )}
    </DestinationList>
  );
}
