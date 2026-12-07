import type { DocHandle, Repo } from "@automerge/automerge-repo/slim";
import { trackEvent } from "#src/lib/analytics.ts";
import { createProfileParticipant } from "#src/lib/createParty.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";

export class JoinPartyValidationError extends Error {
  override name = "JoinPartyValidationError";
}

export interface PendingPartyJoin {
  partyId: Party["id"];
  participantId: PartyParticipant["id"];
  name: string;
}

export interface PendingPartyJoinRef {
  current: PendingPartyJoin | null;
}

/**
 * Joins a party as someone new: adds the user to its participants with their profile
 * details, then lists the party in the profile with that participant as the user.
 * Participants already in the party are left untouched.
 *
 * Both documents are flushed to storage, party first, before it resolves. Pass
 * `pendingJoinRef` from interactive forms so retrying after a failed profile flush
 * reuses the already-flushed participant instead of adding a duplicate.
 *
 * Throws `JoinPartyValidationError` when the name is blank or too long, before anything
 * is written.
 */
export async function joinPartyAsNewParticipant({
  repo,
  partyHandle,
  partyListHandle,
  name,
  pendingJoinRef,
}: {
  repo: Repo;
  partyHandle: DocHandle<Party>;
  partyListHandle: DocHandle<PartyList>;
  name: string;
  pendingJoinRef?: PendingPartyJoinRef;
}): Promise<{ participantId: PartyParticipant["id"]; name: string }> {
  const partyId = partyHandle.documentId;
  const resumed = pendingJoinRef?.current?.partyId === partyId ? pendingJoinRef.current : null;
  let participantId: PartyParticipant["id"];
  let participantName: string;

  if (resumed) {
    participantId = resumed.participantId;
    participantName = resumed.name;
  } else {
    participantName = name.trim();
    const nameError = validatePartyParticipantName(participantName);

    if (nameError) throw new JoinPartyValidationError(nameError);

    participantId = crypto.randomUUID();

    const participant = createProfileParticipant(
      participantId,
      participantName,
      partyListHandle.doc(),
    );

    partyHandle.change((doc) => {
      doc.participants[participantId] = participant;
    });

    // The participant must be stored before the profile points at it.
    await repo.flush([partyId]);

    if (pendingJoinRef) {
      pendingJoinRef.current = { partyId, participantId, name: participantName };
    }
  }

  partyListHandle.change((list) => {
    list.parties[partyId] = true;

    if (list.archivedParties) delete list.archivedParties[partyId];

    if (!list.lastUsedAt) list.lastUsedAt = {};
    list.lastUsedAt[partyId] = Date.now();

    if (!list.participantInParties) list.participantInParties = {};
    list.participantInParties[partyId] = participantId;

    if (list.username.trim() === "") list.username = participantName;
  });

  await repo.flush([partyListHandle.documentId]);

  if (pendingJoinRef) {
    pendingJoinRef.current = null;
  }

  trackEvent("party_joined");

  return { participantId, name: participantName };
}
