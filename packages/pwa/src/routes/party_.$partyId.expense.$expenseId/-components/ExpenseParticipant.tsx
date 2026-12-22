import type { ReactNode } from "react";
import { InitialAvatar } from "#src/components/InitialAvatar.tsx";
import { ParticipantBadge } from "#src/components/ParticipantBadge.tsx";
import type { PartyParticipant } from "#src/models/party.ts";

export function ExpenseParticipant({
  participant,
  children,
}: {
  participant: PartyParticipant;
  children: ReactNode;
}) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-4 py-2.5">
      <InitialAvatar name={participant.name} className="size-9 text-sm" />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 font-medium [overflow-wrap:anywhere]">
        {participant.name}
        <ParticipantBadge participantId={participant.id} />
      </span>
      {children && (
        <span className="flex max-w-[52%] flex-col text-right font-semibold [overflow-wrap:anywhere] tabular-nums">
          {children}
        </span>
      )}
    </li>
  );
}
