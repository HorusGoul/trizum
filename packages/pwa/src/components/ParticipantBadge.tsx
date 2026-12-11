import { Trans } from "@lingui/react/macro";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";

export function ParticipantBadge({
  participantId,
  showYou = false,
  onlyWhenViewing = false,
}: {
  participantId: string;
  showYou?: boolean;
  onlyWhenViewing?: boolean;
}) {
  const { currentParticipant, viewingParticipant, isViewingAsOther } = useViewingParticipant();

  if (onlyWhenViewing && !isViewingAsOther) return null;

  if (participantId === currentParticipant.id) {
    return (
      <span className="bg-accent-500 text-accent-50 shrink-0 rounded-full px-1.5 text-xs font-semibold uppercase">
        {showYou ? <Trans>You</Trans> : <Trans>Me</Trans>}
      </span>
    );
  }

  if (isViewingAsOther && participantId === viewingParticipant.id) {
    return (
      <span className="bg-accent-100 text-accent-900 dark:bg-accent-900 dark:text-accent-100 shrink-0 rounded-full px-1.5 text-xs font-semibold uppercase">
        <Trans>Viewing</Trans>
      </span>
    );
  }

  return null;
}
