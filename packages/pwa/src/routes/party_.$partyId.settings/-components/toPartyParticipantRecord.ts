import type { PartyParticipantChange, PartyParticipantsUpdate } from "#src/hooks/useParty.js";
import type { Party, PartyParticipant } from "#src/models/party.js";
import type { PartyParticipantsFormValues } from "./types.js";

export function toPartyParticipantRecord(
  participants: PartyParticipantsFormValues["participants"],
) {
  const result: Party["participants"] = {};

  for (const participant of participants) {
    const savedParticipant = { ...participant };

    // Nested Automerge objects must be detached before writing the record back.
    if (savedParticipant.paymentMethods !== undefined) {
      savedParticipant.paymentMethods = { ...savedParticipant.paymentMethods };
    }

    result[savedParticipant.id] = savedParticipant;
  }

  return result;
}

/**
 * What the user changed in the participants form compared to `baseline`, the participants
 * the form started from: the people they added in full, and for existing ones only a `name`
 * or `isArchived` the user edited. Rows the user left alone are not included, so saving never
 * writes their stale values over changes synced from another device.
 */
export function getParticipantChanges(
  baseline: readonly PartyParticipant[],
  { participants, friends }: PartyParticipantsFormValues,
): Required<PartyParticipantsUpdate> {
  const baselineById = new Map(baseline.map((participant) => [participant.id, participant]));

  const added = friends
    .map(({ id, name }) => ({ id, name: name.trim() }))
    .filter(({ name }) => name.length > 0);

  const updated: Record<PartyParticipant["id"], PartyParticipantChange> = {};

  for (const participant of participants) {
    const original = baselineById.get(participant.id);

    // Not a row the form started from, so there is nothing to compare it with.
    if (!original) continue;

    const change: PartyParticipantChange = {};

    // Names are saved trimmed, so an edit that only adds spaces isn't a rename.
    const name = participant.name.trim();

    if (participant.name !== original.name && name !== original.name) change.name = name;

    if (Boolean(participant.isArchived) !== Boolean(original.isArchived)) {
      change.isArchived = Boolean(participant.isArchived);
    }

    if (Object.keys(change).length > 0) updated[participant.id] = change;
  }

  return { added, updated };
}
