import { t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import type { AnyDocumentId } from "@automerge/automerge-repo/slim";
import { useId, type ComponentProps, type ReactNode } from "react";
import type { Party, PartyParticipant } from "#src/models/party.js";
import { useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.js";
import { CardLink } from "@trizum/ui/CardLink";
import { Icon } from "@trizum/ui/Icon";
import { ItemActions } from "@trizum/ui/ItemActions";
import type { ModalSheetActionTone } from "@trizum/ui/ModalSheet";
import { cn } from "@trizum/ui/utils";

export interface PartyListCardAction {
  key: string;
  icon: ComponentProps<typeof Icon>["icon"];
  label: ReactNode;
  onAction: () => void;
  tone?: ModalSheetActionTone;
}

interface PartyListCardProps {
  actions?: PartyListCardAction[];
  partyId: AnyDocumentId;
  isArchived?: boolean;
  isPinned?: boolean;
  currentParticipantId?: PartyParticipant["id"] | null;
}

const EMPTY_PARTY_LIST_CARD_ACTIONS: PartyListCardAction[] = [];

export function PartyListCard({
  actions = EMPTY_PARTY_LIST_CARD_ACTIONS,
  partyId,
  isArchived = false,
  isPinned = false,
  currentParticipantId = null,
}: PartyListCardProps) {
  const [party, handle] = useSuspenseDocument<Party>(partyId);
  const titleId = useId();
  const detailsId = useId();

  if (!party || !handle) {
    return null;
  }

  const symbolOrFirstLetter = party.symbol || party.name.charAt(0).toUpperCase();
  const description = party.description.trim();
  const participantPreview = getParticipantPreview(party, currentParticipantId);
  const hasDescription = description.length > 0;
  const hasSupportingCopy = hasDescription || participantPreview !== null;

  const statusBadge = isArchived
    ? {
        icon: "lucide.archive" as const,
        label: <Trans>Archived</Trans>,
      }
    : isPinned
      ? {
          icon: "lucide.pin" as const,
          label: <Trans>Pinned</Trans>,
        }
      : null;

  return (
    <div data-testid="party-list-card">
      <ItemActions
        actions={actions}
        label={t`Party actions`}
        itemLabelId={titleId}
        title={party.name}
        longPressDescription={t`Long press for party actions`}
        placement="card"
      >
        <CardLink
          href={{
            to: "/party/$partyId",
            params: { partyId: party.id },
            search: { tab: "expenses" },
          }}
          aria-labelledby={titleId}
          aria-describedby={hasSupportingCopy ? detailsId : undefined}
          className={hasSupportingCopy ? "items-start" : "items-center"}
        >
          <div className="relative mt-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xl font-semibold text-neutral-950 dark:bg-neutral-800 dark:text-neutral-50">
            <span className="pt-0.5">{symbolOrFirstLetter}</span>

            {statusBadge ? (
              <span className="absolute -right-1 -bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-neutral-950 text-white ring-2 ring-white dark:bg-neutral-50 dark:text-neutral-950 dark:ring-neutral-900">
                <Icon icon={statusBadge.icon} width={11} height={11} />
                <span className="sr-only">{statusBadge.label}</span>
              </span>
            ) : null}
          </div>

          <div
            className={cn(
              "min-w-0 flex-1",
              hasSupportingCopy ? undefined : "flex min-h-14 items-center",
            )}
          >
            <span
              id={titleId}
              className="line-clamp-2 block text-lg font-semibold tracking-tight text-neutral-950 sm:line-clamp-1 dark:text-neutral-50"
            >
              {party.name}
            </span>

            {hasSupportingCopy ? (
              <div id={detailsId}>
                {participantPreview ? (
                  <p className="mt-1 flex min-w-0 items-start gap-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                    <Icon
                      icon="lucide.users"
                      width={16}
                      height={16}
                      aria-hidden="true"
                      className="mt-1 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block sm:hidden">
                        <ParticipantPreviewText preview={participantPreview.mobile} />
                      </span>
                      <span className="line-clamp-1 hidden sm:block">
                        <ParticipantPreviewText preview={participantPreview.desktop} />
                      </span>
                    </span>
                  </p>
                ) : null}

                {hasDescription ? (
                  <p className="mt-1 text-sm leading-6 text-neutral-600 italic dark:text-neutral-400">
                    {description}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardLink>
      </ItemActions>
    </div>
  );
}

function ParticipantPreviewText({
  preview,
}: {
  preview: {
    names: string;
    remainingCount: number;
  };
}) {
  return (
    <>
      {preview.names}
      {preview.remainingCount > 0 ? (
        <>
          {" "}
          <Plural value={preview.remainingCount} one="and # other" other="and # others" />
        </>
      ) : null}
    </>
  );
}

function getParticipantPreview(party: Party, currentParticipantId: PartyParticipant["id"] | null) {
  const visibleParticipantNames: string[] = [];

  for (const participant of Object.values(party.participants)) {
    const participantName = participant.name.trim();

    if (
      !participant.isArchived &&
      participant.id !== currentParticipantId &&
      participantName !== ""
    ) {
      visibleParticipantNames.push(participantName);
    }
  }

  if (visibleParticipantNames.length === 0) {
    return null;
  }

  return {
    mobile: getParticipantPreviewVariant(visibleParticipantNames, 2),
    desktop: getParticipantPreviewVariant(visibleParticipantNames, 3),
  };
}

function getParticipantPreviewVariant(visibleParticipantNames: string[], maxNames: number) {
  const previewNames = visibleParticipantNames.slice(0, maxNames);

  return {
    names: previewNames.join(", "),
    remainingCount: visibleParticipantNames.length - previewNames.length,
  };
}
