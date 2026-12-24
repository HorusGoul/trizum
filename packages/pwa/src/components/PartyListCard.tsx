import { t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import type { AnyDocumentId } from "@automerge/automerge-repo/slim";
import { Suspense, useId, type ComponentProps, type ReactNode } from "react";
import type { Party, PartyExpenseChunkBalances, PartyParticipant } from "#src/models/party.js";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import {
  useMultipleSuspenseDocument,
  useSuspenseDocument,
} from "#src/lib/automerge/suspense-hooks.js";
import { RowLink } from "@trizum/ui/RowLink";
import type { Icon } from "@trizum/ui/Icon";
import { ItemActions } from "@trizum/ui/ItemActions";
import type { ModalSheetActionTone } from "@trizum/ui/ModalSheet";

export interface PartyListCardAction {
  key: string;
  icon: ComponentProps<typeof Icon>["icon"];
  label: string;
  onAction: () => void;
  tone?: ModalSheetActionTone;
}

interface PartyListCardProps {
  actions?: PartyListCardAction[];
  partyId: AnyDocumentId;
  currentParticipantId?: PartyParticipant["id"] | null;
}

const EMPTY_PARTY_LIST_CARD_ACTIONS: PartyListCardAction[] = [];

export function PartyListGroup({ children }: { children: ReactNode }) {
  return (
    <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
      {children}
    </div>
  );
}

export function PartyListCard({
  actions = EMPTY_PARTY_LIST_CARD_ACTIONS,
  partyId,
  currentParticipantId = null,
}: PartyListCardProps) {
  const [party, handle] = useSuspenseDocument<Party>(partyId);
  const titleId = useId();
  const detailsId = useId();

  if (!party || !handle) {
    return null;
  }

  const symbolOrFirstLetter = party.symbol || Array.from(party.name.trim())[0]?.toUpperCase();
  const description = party.description.trim();
  const participantPreview = getParticipantPreview(party, currentParticipantId);
  const hasDescription = description.length > 0;
  const participant = currentParticipantId ? party.participants[currentParticipantId] : undefined;
  const showBalance = participant && !participant.isArchived && party.chunkRefs.length > 0;
  const hasSupportingCopy = hasDescription || participantPreview !== null || showBalance;

  return (
    <div data-testid="party-list-card">
      <ItemActions
        actions={actions}
        label={t`Party actions`}
        itemLabelId={titleId}
        title={party.name}
        longPressDescription={t`Long press for party actions`}
        placement="row"
      >
        <RowLink
          href={{
            to: "/party/$partyId",
            params: { partyId: party.id },
            search: { tab: "expenses" },
          }}
          aria-labelledby={titleId}
          aria-describedby={hasSupportingCopy ? detailsId : undefined}
          className="flex items-start gap-3 px-4 py-3 text-neutral-950 dark:text-neutral-50"
        >
          <span
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-2xl leading-none font-semibold dark:bg-neutral-800"
          >
            {symbolOrFirstLetter}
          </span>
          <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-center">
            <span
              id={titleId}
              className="line-clamp-2 text-lg leading-6 font-semibold tracking-tight wrap-anywhere"
            >
              {party.name}
            </span>
            {hasSupportingCopy ? (
              <div
                id={detailsId}
                className="mt-0.5 text-sm leading-5 text-neutral-600 dark:text-neutral-400"
              >
                {participantPreview ? (
                  <>
                    <p className="truncate sm:hidden">
                      <ParticipantPreviewText preview={participantPreview.mobile} />
                    </p>
                    <p className="hidden truncate sm:block">
                      <ParticipantPreviewText preview={participantPreview.desktop} />
                    </p>
                  </>
                ) : null}
                {hasDescription ? <p className="truncate">{description}</p> : null}
                {showBalance ? (
                  <Suspense fallback={null}>
                    <PersonalBalance party={party} participantId={participant.id} />
                  </Suspense>
                ) : null}
              </div>
            ) : null}
          </div>
        </RowLink>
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

function PersonalBalance({
  party,
  participantId,
}: {
  party: Party;
  participantId: PartyParticipant["id"];
}) {
  const chunks = useMultipleSuspenseDocument<PartyExpenseChunkBalances>(
    party.chunkRefs.map(({ balancesId }) => balancesId),
  );

  let balance = 0;

  for (const { doc } of chunks) {
    // Older summaries can predate the participant. A missing summary makes the total unknown.
    if (doc?.partyId !== party.id || !doc.balances) return null;

    const entry = doc.balances[participantId];

    if (!entry) continue;

    if (!Number.isSafeInteger(entry.stats?.balance)) return null;

    balance += entry.stats.balance;
  }

  if (!balance || !Number.isSafeInteger(balance)) return null;

  return (
    <span className="mt-1 block font-semibold wrap-anywhere tabular-nums">
      <span className="sr-only">
        <Trans>Your balance</Trans>{" "}
      </span>
      <span
        className={
          balance > 0
            ? "text-success-700 dark:text-success-400"
            : "text-danger-700 dark:text-danger-400"
        }
      >
        {balance > 0 ? "+" : ""}
        {formatCurrencyAmount(balance, party.currency, "$0.00")}
      </span>
    </span>
  );
}
