import { Trans } from "@lingui/react/macro";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { cn } from "@trizum/ui/utils";

export function ParticipantBadge({
  participantId,
  showYou = false,
  className,
}: {
  participantId: string;
  showYou?: boolean;
  className?: string;
}) {
  const { currentParticipant, viewingParticipant, isViewingAsOther } = useViewingParticipant();

  if (participantId === currentParticipant.id) {
    return (
      <span
        className={cn(
          "bg-accent-500 text-accent-50 inline-flex h-[18px] shrink-0 items-center rounded-full px-1.5 text-[10px] leading-none font-bold tracking-[0.04em] uppercase",
          className,
        )}
      >
        {showYou ? <Trans>You</Trans> : <Trans>Me</Trans>}
      </span>
    );
  }

  if (isViewingAsOther && participantId === viewingParticipant.id) {
    return (
      <span
        className={cn(
          "bg-accent-100 text-accent-700 dark:bg-accent-900 dark:text-accent-300 inline-flex h-[18px] shrink-0 items-center rounded-full px-1.5 text-[10px] leading-none font-bold tracking-[0.04em] uppercase",
          className,
        )}
      >
        <Trans>Viewing</Trans>
      </span>
    );
  }

  return null;
}
