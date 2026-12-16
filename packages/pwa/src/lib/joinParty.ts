import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import { appendTimeline } from "#src/models/timeline.ts";
import type { DocHandle, Repo } from "@automerge/automerge-repo/slim";
import { trackEvent } from "#src/lib/analytics.ts";
import { createProfileParticipant } from "#src/lib/createParty.ts";
import { getPaymentMethods } from "#src/lib/paymentMethods.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";
import { paymentMethodTypes, type PaymentMethods } from "#src/models/paymentMethod.ts";

export class JoinPartyValidationError extends Error {
  override name = "JoinPartyValidationError";
}

/** A participant added by an attempt whose profile entry has not been stored yet. */
export interface PendingPartyJoin {
  partyId: Party["id"];
  participantId: PartyParticipant["id"];
  /** The profile name an earlier attempt wrote, which a retry may still change. */
  writtenUsername?: string;
  /** How the profile listed the party before an attempt first wrote it. */
  previousListing?: PartyListing;
}

export interface PendingPartyJoinRef {
  current: PendingPartyJoin | null;
}

export type JoinPartyResult =
  /** The user was added as a new participant and now belongs to the party. */
  | { status: "joined"; participantId: PartyParticipant["id"]; name: string }
  /**
   * The profile already belonged to the party, for example because another device joined it
   * while this form was open. Nothing was added and the existing membership was kept.
   */
  | { status: "already-member"; participantId: PartyParticipant["id"]; name: string };

/**
 * The participant the profile already is in a party, or `undefined` when the profile does not
 * belong to it. A membership pointing at a participant missing from the party does not count.
 */
export function getLiveMembership(
  partyList: PartyList,
  party: Party,
): PartyParticipant | undefined {
  if (partyList.parties[party.id] !== true) return undefined;

  const participantId = partyList.participantInParties?.[party.id];

  return participantId === undefined ? undefined : party.participants[participantId];
}

/**
 * Joins a party as someone new: adds the user to its participants with their profile
 * details, then lists the party in the profile with that participant as the user.
 * Participants already in the party are left untouched.
 *
 * Both documents are flushed to storage, party first, before it resolves. Pass
 * `pendingJoinRef` from interactive forms: the participant is recorded there as soon as it
 * is added, so retrying after any failed flush reuses it (with the latest name) instead of
 * adding a duplicate, and re-adds it if someone removed it in the meantime.
 *
 * When the live profile already belongs to the party through another participant, nothing
 * is written and `already-member` is returned without emitting `party_joined`.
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
  pendingSelectionRef,
}: {
  repo: Repo;
  partyHandle: DocHandle<Party>;
  partyListHandle: DocHandle<PartyList>;
  name: string;
  pendingJoinRef?: PendingPartyJoinRef;
  /** A choice of an existing participant that did not finish, given up before joining. */
  pendingSelectionRef?: PendingPartySelectionRef;
}): Promise<JoinPartyResult> {
  const partyId = partyHandle.documentId;

  // The membership a failed choice wrote is this device's own, not one synced from elsewhere.
  if (pendingSelectionRef) {
    await abandonPendingSelection({ repo, partyHandle, partyListHandle, pendingSelectionRef });
  }

  const pending = pendingJoinRef?.current?.partyId === partyId ? pendingJoinRef.current : null;
  const participantId = pending?.participantId ?? crypto.randomUUID();

  /** A membership synced from elsewhere, not the one this attempt is writing. */
  function getOtherMembership() {
    const membership = getLiveMembership(partyListHandle.doc(), partyHandle.doc());

    return membership && membership.id !== participantId ? membership : undefined;
  }

  /**
   * Keeps a membership synced from elsewhere. Any provisional participant or profile name
   * an earlier or this attempt wrote is undone and flushed first, so the party is not left
   * with a duplicate and a blank profile does not keep the abandoned name.
   */
  async function adoptMembership(
    membership: PartyParticipant,
    hasProvisional: boolean,
    activeAttempt: PendingPartyJoin | null,
  ): Promise<JoinPartyResult> {
    if (hasProvisional) {
      if (partyHandle.doc().participants[participantId]) {
        partyHandle.change((doc) => {
          delete doc.participants[participantId];
        });
      }

      // Always flush when this attempt touched the party, even if the deletion already ran
      // in memory during an earlier attempt whose flush failed.
      await repo.flush([partyId]);
    }

    if (activeAttempt?.writtenUsername !== undefined) {
      if ((partyListHandle.doc().username ?? "").trim() === activeAttempt.writtenUsername) {
        partyListHandle.change((list) => {
          list.username = "";
        });
      }
    }

    // Flush the profile even when no username cleanup ran so the adopted membership is durable.
    await repo.flush([partyListHandle.documentId]);

    if (activeAttempt) activeAttempt.writtenUsername = undefined;

    if (pendingJoinRef) pendingJoinRef.current = null;

    return { status: "already-member", participantId: membership.id, name: membership.name };
  }

  const existingMembership = getOtherMembership();

  if (existingMembership) return adoptMembership(existingMembership, pending !== null, pending);

  const participantName = name.trim();
  const nameError = validatePartyParticipantName(participantName);

  if (nameError) throw new JoinPartyValidationError(nameError);

  const attempt: PendingPartyJoin = pending ?? { partyId, participantId };

  // Recorded before the first write and flush, so a retry after any failure reuses this ID.
  if (pendingJoinRef) pendingJoinRef.current = attempt;

  /**
   * Writes the participant with the latest name, or adds it again if someone removed it
   * meanwhile. The party is flushed again whenever it changed, so it is stored before the
   * profile points at it. Returns whether the participant is still there afterwards.
   */
  async function storeParticipant(maxTries: number) {
    for (let tries = 0; tries < maxTries; tries++) {
      partyHandle.change((doc) => {
        const participant = doc.participants[participantId];

        if (!participant) {
          doc.participants[participantId] = createProfileParticipant(
            participantId,
            participantName,
            partyListHandle.doc(),
          );
        } else if (participant.name !== participantName) {
          participant.name = participantName;
        }
      });

      await repo.flush([partyId]);

      if (partyHandle.doc().participants[participantId]) return true;
    }

    return false;
  }

  /**
   * Undoes the membership and profile name this join wrote and stores the profile, then
   * forgets the attempt, as its participant was removed and cannot be joined as.
   */
  async function giveUpJoin() {
    if (attempt.previousListing || attempt.writtenUsername !== undefined) {
      revertJoin(partyListHandle, partyId, attempt);
      await repo.flush([partyListHandle.documentId]);
      attempt.writtenUsername = undefined;
    }

    if (pendingJoinRef) pendingJoinRef.current = null;
  }

  if (!(await storeParticipant(3))) {
    // An earlier attempt may have pointed the profile at this participant in memory.
    await giveUpJoin();

    throw new Error("The new participant was removed before the profile could point at it");
  }

  // Another device may have joined while the party was being stored.
  const syncedMembership = getOtherMembership();

  if (syncedMembership) return adoptMembership(syncedMembership, true, attempt);

  attempt.previousListing ??= readListing(partyListHandle.doc(), partyId);

  partyListHandle.change((list) => {
    list.parties[partyId] = true;

    if (list.archivedParties) delete list.archivedParties[partyId];

    if (!list.lastUsedAt) list.lastUsedAt = {};
    list.lastUsedAt[partyId] = Date.now();

    if (!list.participantInParties) list.participantInParties = {};
    list.participantInParties[partyId] = participantId;

    const username = (list.username ?? "").trim();

    // Fill a blank profile name, or replace the one an earlier attempt wrote.
    if (username === "" || username === attempt.writtenUsername) {
      if (username !== participantName) list.username = participantName;

      attempt.writtenUsername = participantName;
    }
  });

  await repo.flush([partyListHandle.documentId]);

  // Another device may have joined while the profile was being stored. Its membership won,
  // so this participant would be a duplicate of the user.
  const membershipSyncedDuringProfileFlush = getOtherMembership();

  if (membershipSyncedDuringProfileFlush) {
    return adoptMembership(membershipSyncedDuringProfileFlush, true, attempt);
  }

  // Someone may have removed the participant while the profile was being stored. Add it back
  // rather than opening a party the user is not in.
  if (!partyHandle.doc().participants[participantId]) {
    const restored = await storeParticipant(2);

    // Another device may have synced a membership while the participant was being restored.
    const membershipSyncedDuringRestore = getOtherMembership();

    if (membershipSyncedDuringRestore) {
      return adoptMembership(membershipSyncedDuringRestore, true, attempt);
    }

    if (!restored) {
      await giveUpJoin();

      throw new Error("The new participant was removed before the party could be opened");
    }
  }

  if (pendingJoinRef) pendingJoinRef.current = null;

  trackEvent("party_joined");

  await appendTimeline(
    repo,
    partyHandle,
    { type: "participant.joined", participantId, name: participantName },
    participantId,
  );

  return { status: "joined", participantId, name: participantName };
}

/**
 * How a profile listed a party: whether it did, as which participant, whether it was
 * archived, and when it was last opened.
 */
interface PartyListing {
  wasListed: boolean;
  previousParticipantId: PartyParticipant["id"] | undefined;
  wasArchived: boolean;
  previousLastUsedAt: number | undefined;
}

function readListing(partyList: PartyList, partyId: Party["id"]): PartyListing {
  return {
    wasListed: partyList.parties[partyId] === true,
    previousParticipantId: partyList.participantInParties?.[partyId],
    wasArchived: partyList.archivedParties?.[partyId] === true,
    previousLastUsedAt: partyList.lastUsedAt?.[partyId],
  };
}

/**
 * Undoes a membership this device wrote but could not complete, back to `listing`. Left alone
 * when the profile now points at someone else, such as a membership synced from elsewhere.
 * Does not flush.
 */
function revertMembership(
  partyListHandle: DocHandle<PartyList>,
  partyId: Party["id"],
  writtenParticipantId: PartyParticipant["id"],
  listing: PartyListing,
) {
  if (partyListHandle.doc().participantInParties?.[partyId] !== writtenParticipantId) return;

  partyListHandle.change((list) => {
    if (!listing.wasListed) delete list.parties[partyId];

    if (listing.previousLastUsedAt === undefined) {
      if (list.lastUsedAt?.[partyId] !== undefined) delete list.lastUsedAt[partyId];
    } else if (list.lastUsedAt?.[partyId] !== listing.previousLastUsedAt) {
      list.lastUsedAt ??= {};
      list.lastUsedAt[partyId] = listing.previousLastUsedAt;
    }

    if (listing.wasArchived && list.archivedParties?.[partyId] !== true) {
      list.archivedParties ??= {};
      list.archivedParties[partyId] = true;
    }

    if (listing.previousParticipantId === undefined) {
      delete list.participantInParties[partyId];
    } else {
      list.participantInParties[partyId] = listing.previousParticipantId;
    }
  });
}

/**
 * Undoes what a join as someone new wrote to the profile: its membership, and the profile
 * name it filled in when there was none. Does not flush.
 */
function revertJoin(
  partyListHandle: DocHandle<PartyList>,
  partyId: Party["id"],
  attempt: PendingPartyJoin,
) {
  if (attempt.previousListing) {
    revertMembership(partyListHandle, partyId, attempt.participantId, attempt.previousListing);
  }

  const { writtenUsername } = attempt;

  if (
    writtenUsername !== undefined &&
    (partyListHandle.doc().username ?? "").trim() === writtenUsername
  ) {
    partyListHandle.change((list) => {
      list.username = "";
    });
  }
}

/**
 * Gives up a join as someone new that did not finish, for example because the user then
 * picked an existing participant instead: removes the participant it added, the membership
 * it wrote, and the profile name it filled in, and stores both documents. Does nothing
 * without a pending join.
 *
 * `keepParticipantId` keeps the participant it added when that is the one the user is now
 * picking, so the choice does not remove the very participant it selects.
 */
export async function abandonPendingJoin({
  repo,
  partyHandle,
  partyListHandle,
  pendingJoinRef,
  keepParticipantId,
}: {
  repo: Repo;
  partyHandle: DocHandle<Party>;
  partyListHandle: DocHandle<PartyList>;
  pendingJoinRef: PendingPartyJoinRef;
  keepParticipantId?: PartyParticipant["id"];
}) {
  const pending = pendingJoinRef.current;
  const partyId = partyHandle.documentId;

  if (pending?.partyId !== partyId) return;

  if (
    pending.participantId !== keepParticipantId &&
    partyHandle.doc().participants[pending.participantId]
  ) {
    partyHandle.change((doc) => {
      delete doc.participants[pending.participantId];
    });
  }

  revertJoin(partyListHandle, partyId, pending);

  await repo.flush([partyId, partyListHandle.documentId]);

  pending.writtenUsername = undefined;
  pendingJoinRef.current = null;
}

/** The profile details copied onto a participant the user claims as themselves. */
type ParticipantProfileDetails = Pick<PartyParticipant, "phone" | "paymentMethods" | "avatarId">;

/**
 * A choice of an existing participant that has not finished: what the profile was before it
 * first ran, and the participant it copied profile details onto, with what they had before.
 */
export interface PendingPartySelection {
  partyId: Party["id"];
  /** Whether the profile did not belong to the party yet, so this is a join. */
  isJoining: boolean;
  previousListing: PartyListing;
  /** The participant the profile was last pointed at in memory, if any. */
  writtenParticipantId?: PartyParticipant["id"];
  detailsTarget?: {
    participantId: PartyParticipant["id"];
    previousDetails: ParticipantProfileDetails;
    /**
     * What this choice last wrote. Rolling back only restores a detail that still has this
     * value, so an edit another device made meanwhile is kept.
     */
    appliedDetails: ParticipantProfileDetails;
    /** Whether the party document with these copied details ever finished flushing. */
    partyFlushed: boolean;
  };
}

export interface PendingPartySelectionRef {
  current: PendingPartySelection | null;
}

export type SelectParticipantResult = {
  participantId: PartyParticipant["id"];
  name: string;
  /**
   * `joined` when the profile did not belong to the party, `switched` when it was another
   * participant before, `unchanged` when it already was this one, and `already-member` when
   * another device's membership arrived while this join was saving.
   */
  status: "joined" | "switched" | "unchanged" | "already-member";
};

function readProfileDetails(participant: PartyParticipant): ParticipantProfileDetails {
  return {
    phone: participant.phone,
    // Values read from the document are copied, so they can be written back later.
    paymentMethods: participant.paymentMethods ? { ...participant.paymentMethods } : undefined,
    avatarId: participant.avatarId,
  };
}

const profileDetailKeys = ["phone", "paymentMethods", "avatarId"] as const;

type ProfileDetailKey = (typeof profileDetailKeys)[number];

/** Whether two sets of payment methods hold the same values. */
function isSamePaymentMethods(a: PaymentMethods | undefined, b: PaymentMethods | undefined) {
  if (a === undefined || b === undefined) return a === b;

  return paymentMethodTypes.every((type) => a[type] === b[type]);
}

/** Whether `key` has the same value in both sets of details. */
function isSameDetail(
  key: ProfileDetailKey,
  a: ParticipantProfileDetails,
  b: ParticipantProfileDetails,
): boolean {
  if (key === "paymentMethods") return isSamePaymentMethods(a.paymentMethods, b.paymentMethods);

  return a[key] === b[key];
}

/**
 * Sets each listed detail, removing the ones that are `undefined`. Only the details in `keys`
 * are touched. Does nothing when the participant is gone.
 */
function writeProfileDetails(
  partyHandle: DocHandle<Party>,
  participantId: PartyParticipant["id"],
  details: ParticipantProfileDetails,
  keys: readonly ProfileDetailKey[] = profileDetailKeys,
) {
  if (keys.length === 0) return;

  partyHandle.change((doc) => {
    const participant = doc.participants[participantId];

    if (!participant) return;

    if (keys.includes("phone")) {
      if (details.phone === undefined) delete participant.phone;
      else if (participant.phone !== details.phone) participant.phone = details.phone;
    }

    if (keys.includes("avatarId")) {
      if (details.avatarId === undefined) delete participant.avatarId;
      else if (participant.avatarId !== details.avatarId) participant.avatarId = details.avatarId;
    }

    if (keys.includes("paymentMethods")) {
      // Materialize the legacy phone-to-Bizum fallback when updating an existing map so
      // clearing keys in place preserves both concurrent replica additions and Bizum.
      const effectiveMethods =
        details.paymentMethods ??
        (participant.paymentMethods ? getPaymentMethods(details) : undefined);

      if (effectiveMethods !== undefined) {
        // Mutate existing maps per key so concurrent edits to other methods merge cleanly.
        participant.paymentMethods ??= {};

        for (const type of paymentMethodTypes) {
          const nextValue = effectiveMethods[type];

          if (nextValue === undefined) {
            if (type in participant.paymentMethods) delete participant.paymentMethods[type];
          } else if (participant.paymentMethods[type] !== nextValue) {
            participant.paymentMethods[type] = nextValue;
          }
        }
      }
    }
  });
}

/**
 * Gives up a choice of an existing participant that did not finish: gives the participant it
 * copied profile details onto its own details back and undoes the membership it wrote, then
 * stores both documents. Does nothing without a pending choice.
 *
 * `keepDetailsForParticipantId` preserves copied details when that participant is the synced
 * membership being adopted, matching `adoptSyncedMembership`.
 */
export async function abandonPendingSelection({
  repo,
  partyHandle,
  partyListHandle,
  pendingSelectionRef,
  keepDetailsForParticipantId,
}: {
  repo: Repo;
  partyHandle: DocHandle<Party>;
  partyListHandle: DocHandle<PartyList>;
  pendingSelectionRef: PendingPartySelectionRef;
  keepDetailsForParticipantId?: PartyParticipant["id"];
}) {
  const selection = pendingSelectionRef.current;
  const partyId = partyHandle.documentId;

  if (selection?.partyId !== partyId) return;

  if (
    selection.detailsTarget &&
    selection.detailsTarget.participantId !== keepDetailsForParticipantId
  ) {
    await restoreDetailsTarget(repo, partyHandle, selection);
  }

  if (selection.writtenParticipantId !== undefined) {
    revertMembership(
      partyListHandle,
      partyId,
      selection.writtenParticipantId,
      selection.previousListing,
    );
    await repo.flush([partyListHandle.documentId]);
    selection.writtenParticipantId = undefined;
  } else if (keepDetailsForParticipantId !== undefined) {
    await repo.flush([partyListHandle.documentId]);
  }

  selection.detailsTarget = undefined;
  pendingSelectionRef.current = null;
}

async function restoreDetailsTarget(
  repo: Repo,
  partyHandle: DocHandle<Party>,
  selection: PendingPartySelection,
) {
  const target = selection.detailsTarget;

  if (!target) return;

  const participant = partyHandle.doc().participants[target.participantId];

  if (participant) {
    const current = readProfileDetails(participant);

    const untouchedScalarKeys = (["phone", "avatarId"] as const).filter((key) =>
      isSameDetail(key, current, target.appliedDetails),
    );

    const untouchedMethodTypes = paymentMethodTypes.filter(
      (type) => current.paymentMethods?.[type] === target.appliedDetails.paymentMethods?.[type],
    );

    const hasScalarRestore = untouchedScalarKeys.length > 0;
    const hasMethodRestore = untouchedMethodTypes.length > 0;

    if (hasScalarRestore || hasMethodRestore) {
      partyHandle.change((doc) => {
        const entry = doc.participants[target.participantId];

        if (!entry) return;

        if (untouchedScalarKeys.includes("phone")) {
          if (target.previousDetails.phone === undefined) delete entry.phone;
          else if (entry.phone !== target.previousDetails.phone) {
            entry.phone = target.previousDetails.phone;
          }
        }

        if (untouchedScalarKeys.includes("avatarId")) {
          if (target.previousDetails.avatarId === undefined) delete entry.avatarId;
          else if (entry.avatarId !== target.previousDetails.avatarId) {
            entry.avatarId = target.previousDetails.avatarId;
          }
        }

        // When this attempt created the map on an unflushed party write and no concurrent
        // keys exist inside it, remove the map itself so an independent offline map creation
        // on another replica wins cleanly on merge instead of conflicting with an empty `{}`.
        const allMethodsUntouched = untouchedMethodTypes.length === paymentMethodTypes.length;

        if (
          target.previousDetails.paymentMethods === undefined &&
          !target.partyFlushed &&
          allMethodsUntouched
        ) {
          delete entry.paymentMethods;
        } else {
          // Otherwise restore payment methods per key (never deleting the whole map), so a
          // concurrent method added on another replica merges cleanly even after rollback.
          // Materialize the legacy phone-to-Bizum fallback when restoring into an existing map.
          const effectivePreviousMethods =
            target.previousDetails.paymentMethods ??
            (entry.paymentMethods ? getPaymentMethods(target.previousDetails) : undefined);

          for (const type of untouchedMethodTypes) {
            const previousValue = effectivePreviousMethods?.[type];

            if (previousValue === undefined) {
              if (entry.paymentMethods && type in entry.paymentMethods) {
                delete entry.paymentMethods[type];
              }
            } else {
              entry.paymentMethods ??= {};

              if (entry.paymentMethods[type] !== previousValue) {
                entry.paymentMethods[type] = previousValue;
              }
            }
          }
        }
      });
    }

    await repo.flush([partyHandle.documentId]);
  }

  selection.detailsTarget = undefined;
}

/**
 * Makes the profile belong to the party as an existing participant. When the profile did not
 * belong to the party yet, the participant gets the profile details (phone, payment methods,
 * avatar) and `party_joined` is emitted; otherwise switching to someone else emits
 * `party_participant_switched`. Both documents are flushed, party first, before it resolves.
 *
 * Pass the same `pendingSelectionRef` to every attempt: when a flush fails and the user then
 * picks someone else, the participant picked before gets its own details back. Pass
 * `pendingJoinRef` too, so a join as someone new that did not finish is given up first.
 *
 * Throws, after undoing what it wrote, when the participant is removed before it finishes.
 */
export async function selectExistingParticipant({
  repo,
  partyHandle,
  partyListHandle,
  participantId,
  confirmedName,
  pendingSelectionRef,
  pendingJoinRef,
}: {
  repo: Repo;
  partyHandle: DocHandle<Party>;
  partyListHandle: DocHandle<PartyList>;
  participantId: PartyParticipant["id"];
  /** Name shown when the user explicitly confirmed this namesake. */
  confirmedName?: string;
  pendingSelectionRef: PendingPartySelectionRef;
  pendingJoinRef?: PendingPartyJoinRef;
}): Promise<SelectParticipantResult> {
  const partyId = partyHandle.documentId;

  if (pendingJoinRef) {
    await abandonPendingJoin({
      repo,
      partyHandle,
      partyListHandle,
      pendingJoinRef,
      keepParticipantId: participantId,
    });
  }

  const participant = partyHandle.doc().participants[participantId];

  if (!participant) {
    // An earlier attempt of this choice may still have its membership and copied details in
    // memory: undo them, so a later choice does not start from a dangling membership.
    await abandonPendingSelection({ repo, partyHandle, partyListHandle, pendingSelectionRef });

    throw new Error("The selected participant no longer exists");
  }

  let selection =
    pendingSelectionRef.current?.partyId === partyId ? pendingSelectionRef.current : null;

  if (!selection) {
    const partyList = partyListHandle.doc();

    selection = {
      partyId,
      isJoining: getLiveMembership(partyList, partyHandle.doc()) === undefined,
      previousListing: readListing(partyList, partyId),
    };
    pendingSelectionRef.current = selection;
  }

  const attempt = selection;

  /** Undoes this choice and throws, as the participant was removed while it was stored. */
  async function failAsRemoved(): Promise<never> {
    await abandonPendingSelection({ repo, partyHandle, partyListHandle, pendingSelectionRef });

    throw new Error("The selected participant was removed before the party could be opened");
  }

  /**
   * Keeps a membership synced from another device while this join was saving, giving back
   * any profile details this choice copied onto another participant first and ensuring the
   * winning profile membership is flushed to storage.
   */
  async function adoptSyncedMembership(
    membership: PartyParticipant,
  ): Promise<SelectParticipantResult> {
    if (attempt.detailsTarget && attempt.detailsTarget.participantId !== membership.id) {
      await restoreDetailsTarget(repo, partyHandle, attempt);
    }

    await repo.flush([partyListHandle.documentId]);
    pendingSelectionRef.current = null;

    return { status: "already-member", participantId: membership.id, name: membership.name };
  }

  if (attempt.isJoining) {
    const syncedBeforeWrite = getLiveMembership(partyListHandle.doc(), partyHandle.doc());

    if (
      syncedBeforeWrite &&
      (attempt.writtenParticipantId === undefined ||
        syncedBeforeWrite.id !== attempt.writtenParticipantId)
    ) {
      return adoptSyncedMembership(syncedBeforeWrite);
    }
  }

  // Someone picked before gets back the details this choice copied onto them.
  if (attempt.detailsTarget && attempt.detailsTarget.participantId !== participantId) {
    await restoreDetailsTarget(repo, partyHandle, attempt);
  }

  // Re-read the target participant after any awaited rollback so synced details are captured.
  const latestParticipant = partyHandle.doc().participants[participantId];

  if (!latestParticipant) return failAsRemoved();

  if (attempt.isJoining) {
    // Rollback can yield to sync. Recheck before copying any profile details.
    const duplicates = getDuplicateParticipantNumbers(
      Object.values(partyHandle.doc().participants),
    );

    if (
      latestParticipant.isArchived ||
      ((duplicates.has(participantId) || confirmedName !== undefined) &&
        confirmedName !== latestParticipant.name)
    ) {
      throw new Error("The participant selection needs confirmation");
    }

    const profileParticipant = createProfileParticipant(
      participantId,
      latestParticipant.name,
      partyListHandle.doc(),
    );

    const appliedDetails: ParticipantProfileDetails = {
      phone: profileParticipant.phone,
      paymentMethods:
        profileParticipant.paymentMethods ??
        (latestParticipant.paymentMethods ? getPaymentMethods(profileParticipant) : undefined),
      avatarId: profileParticipant.avatarId,
    };

    attempt.detailsTarget ??= {
      participantId,
      previousDetails: readProfileDetails(latestParticipant),
      appliedDetails,
      partyFlushed: false,
    };
    attempt.detailsTarget.appliedDetails = appliedDetails;

    writeProfileDetails(partyHandle, participantId, appliedDetails);
    await repo.flush([partyId]);
    attempt.detailsTarget.partyFlushed = true;

    const syncedDuringPartyFlush = getLiveMembership(partyListHandle.doc(), partyHandle.doc());

    if (
      syncedDuringPartyFlush &&
      (attempt.writtenParticipantId === undefined ||
        syncedDuringPartyFlush.id !== attempt.writtenParticipantId)
    ) {
      return adoptSyncedMembership(syncedDuringPartyFlush);
    }

    if (!partyHandle.doc().participants[participantId]) await failAsRemoved();
  }

  partyListHandle.change((list) => {
    list.parties[partyId] = true;

    if (list.archivedParties) delete list.archivedParties[partyId];

    if (!list.lastUsedAt) list.lastUsedAt = {};
    list.lastUsedAt[partyId] = Date.now();

    if (!list.participantInParties) list.participantInParties = {};
    list.participantInParties[partyId] = participantId;
  });
  attempt.writtenParticipantId = participantId;

  await repo.flush([partyListHandle.documentId]);

  if (attempt.isJoining) {
    const syncedDuringProfileFlush = getLiveMembership(partyListHandle.doc(), partyHandle.doc());

    if (syncedDuringProfileFlush && syncedDuringProfileFlush.id !== participantId) {
      return adoptSyncedMembership(syncedDuringProfileFlush);
    }
  }

  const selected = partyHandle.doc().participants[participantId];

  if (!selected) return failAsRemoved();

  pendingSelectionRef.current = null;

  if (attempt.isJoining) {
    trackEvent("party_joined");

    await appendTimeline(
      repo,
      partyHandle,
      { type: "participant.joined", participantId, name: selected.name },
      participantId,
    );

    return { status: "joined", participantId, name: selected.name };
  }

  if (attempt.previousListing.previousParticipantId === participantId) {
    return { status: "unchanged", participantId, name: selected.name };
  }

  trackEvent("party_participant_switched");

  return { status: "switched", participantId, name: selected.name };
}
