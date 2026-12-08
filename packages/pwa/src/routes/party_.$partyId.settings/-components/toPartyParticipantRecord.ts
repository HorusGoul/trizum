import type { PartyParticipantChange, PartyParticipantsUpdate } from "#src/hooks/useParty.js";
import type { Party, PartyParticipant } from "#src/models/party.js";
import type { PartyParticipantsFormValues } from "./types.js";

export function toPartyParticipantRecord(
  participants: PartyParticipantsFormValues["participants"],
) {
  const result: Party["participants"] = {};

  for (const participant of participants) {
    const savedParticipant: PartyParticipant =
      "__isNew" in participant
        ? {
            id: participant.id,
            name: participant.name,
          }
        : { ...participant };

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
  participants: PartyParticipantsFormValues["participants"],
): Required<PartyParticipantsUpdate> {
  const baselineById = new Map(baseline.map((participant) => [participant.id, participant]));
  const added: PartyParticipant[] = [];
  const updated: Record<PartyParticipant["id"], PartyParticipantChange> = {};

  for (const participant of participants) {
    if ("__isNew" in participant) {
      added.push({ id: participant.id, name: participant.name });
      continue;
    }

    const original = baselineById.get(participant.id);

    // Not a row the form started from, so there is nothing to compare it with.
    if (!original) continue;

    const change: PartyParticipantChange = {};

    if (participant.name !== original.name) change.name = participant.name;

    if (Boolean(participant.isArchived) !== Boolean(original.isArchived)) {
      change.isArchived = Boolean(participant.isArchived);
    }

    if (Object.keys(change).length > 0) updated[participant.id] = change;
  }

  return { added, updated };
}

/** Anything with form state, such as a TanStack `FormApi`, for `trackUntouchedParticipants`. */
interface ParticipantsFormState {
  readonly state: { isTouched: boolean; values: PartyParticipantsFormValues };
  readonly store: { subscribe(listener: () => void): { unsubscribe(): void } };
}

/**
 * Calls `onBaseline` with the participants the form shows, now and whenever they change
 * while the user has not touched the form. Until then the form refreshes itself from synced
 * data, so the latest untouched values are what the user's edits start from.
 *
 * Returns a function that stops tracking.
 */
export function trackUntouchedParticipants(
  form: ParticipantsFormState,
  onBaseline: (participants: PartyParticipantsFormValues["participants"]) => void,
): () => void {
  let last: PartyParticipantsFormValues["participants"] | undefined;

  function update() {
    if (form.state.isTouched) return;

    const { participants } = form.state.values;

    if (participants === last) return;

    last = participants;
    onBaseline(participants);
  }

  update();

  const subscription = form.store.subscribe(update);

  return () => subscription.unsubscribe();
}
