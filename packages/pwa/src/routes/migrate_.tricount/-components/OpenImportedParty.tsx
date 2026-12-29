import { Trans, useLingui } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@trizum/ui/Button";
import { ConfirmNamesake, NamesakeDetails } from "#src/components/ConfirmNamesake.tsx";
import { usePartyListDocument } from "#src/hooks/usePartyList.ts";
import { appWorker } from "#src/lib/appWorker/client.ts";
import {
  selectExistingParticipant,
  abandonPendingSelection,
  type PendingPartySelection,
} from "#src/lib/joinParty.ts";
import { createSubmissionState, submitThenNavigate } from "#src/lib/submitThenNavigate.ts";
import type { Party } from "#src/models/party.ts";
import type { MigrationParticipant } from "#src/models/migrationData.ts";

export function OpenImportedParty({
  partyId,
  participant,
  option,
  onLockChange,
}: {
  partyId?: Party["id"];
  participant?: MigrationParticipant;
  option?: number;
  onLockChange: (locked: boolean) => void;
}) {
  const { t } = useLingui();
  const name = participant?.name;
  const { repo, partyListHandle } = usePartyListDocument();
  const navigate = useNavigate();
  const submission = useRef(createSubmissionState<void>());
  const pendingSelectionRef = useRef<PendingPartySelection | null>(null);
  const [confirming, setConfirming] = useState<{ party: Party | undefined }>();
  const [opening, setOpening] = useState(false);

  async function open(confirmedName?: string) {
    if (!partyId || opening) return;
    setOpening(true);
    onLockChange(true);

    try {
      if (option && !confirmedName && !submission.current.completed) {
        const ready = await appWorker.recalculateBalances(partyId);

        // An unavailable chunk leaves the balance map empty even if someone owes money.
        setConfirming({ party: ready ? (await repo.find<Party>(partyId)).doc() : undefined });
      } else {
        await submitThenNavigate(submission.current, {
          submit: async () => {
            if (!confirmedName) await appWorker.recalculateBalances(partyId);

            if (!participant) return;
            const partyHandle = await repo.find<Party>(partyId);

            try {
              await selectExistingParticipant({
                repo,
                partyHandle,
                partyListHandle,
                participantId: participant.id,
                confirmedName,
                pendingSelectionRef,
              });
            } catch (error) {
              await abandonPendingSelection({
                repo,
                partyHandle,
                partyListHandle,
                pendingSelectionRef,
              });
              throw error;
            }
          },
          navigate: () => navigate({ to: `/party/${partyId}`, replace: true }),
        });
      }
    } catch {
      toast.error(t`Could not open the party`);
    }

    setOpening(false);
    onLockChange(!!submission.current.completed);
  }

  return (
    <>
      <Button
        color="accent"
        size="lg"
        className="font-semibold"
        isDisabled={!partyId}
        isPending={opening}
        onPress={() => void open()}
      >
        {name ? (
          <span className="truncate">
            <Trans>Join as {name}</Trans>
          </span>
        ) : (
          <Trans>View party</Trans>
        )}
      </Button>
      {confirming && participant && (
        <ConfirmNamesake
          name={participant.name}
          details={
            <NamesakeDetails
              party={confirming.party}
              participantId={participant.id}
              option={option}
            />
          }
          onDismiss={() => setConfirming(undefined)}
          onConfirm={() => {
            setConfirming(undefined);
            void open(participant.name);
          }}
        />
      )}
    </>
  );
}
