import type { DocHandle, DocumentId, Repo } from "@automerge/automerge-repo/slim";
import { trackEvent } from "#src/lib/analytics.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import {
  validatePartyDescription,
  validatePartyParticipantName,
  validatePartySymbol,
  validatePartyTitle,
} from "#src/lib/validation.ts";
import { DEFAULT_PARTY_SYMBOL, type Party, type PartyParticipant } from "#src/models/party.ts";
import type { PartyList } from "#src/models/partyList.ts";
import { paymentMethodTypes, type PaymentMethods } from "#src/models/paymentMethod.ts";

export interface CreatePartyValues {
  name: string;
  symbol?: string;
  description?: string;
  currency: CurrencyCode;
  /**
   * The creator's name in this party, which everyone in it sees. Blank falls back to the
   * profile name; with neither, the creation is rejected.
   */
  creatorName?: string;
  /** Other people to add now. Blank names are ignored. */
  otherParticipants?: { id?: string; name: string }[];
  /**
   * Text still typed in the "add someone" field when the user submitted. Commas
   * separate several names, so nothing the user typed is lost.
   */
  pendingParticipantName?: string;
}

export interface CreatedPartyResult {
  partyId: DocumentId;
  creatorParticipantId: PartyParticipant["id"];
}

/** Which value of the form was rejected, so the form can point at it. */
export type CreatePartyInvalidField = "name" | "description" | "creatorName" | "participants";

export class CreatePartyValidationError extends Error {
  override name = "CreatePartyValidationError";

  constructor(
    message: string,
    readonly field: CreatePartyInvalidField,
  ) {
    super(message);
  }
}

/** Splits the pending "add someone" text into names, ignoring blanks. */
export function splitParticipantNames(value: string | undefined): string[] {
  if (!value) return [];

  return value
    .split(/[,\n]/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
}

/** The first error among names typed to add, such as "Ana, Ben", or `null`. */
export function getParticipantNamesError(value: string | undefined): string | null {
  for (const name of splitParticipantNames(value)) {
    const error = validatePartyParticipantName(name);

    if (error) return error;
  }

  return null;
}

/**
 * Copies the profile's payment methods into a new plain object. Values read from a
 * party-list document belong to that document and cannot be assigned into another one.
 */
function detachPaymentMethods(methods: PaymentMethods | undefined): PaymentMethods | undefined {
  // An explicit empty map means the user removed every method, including the legacy phone
  // fallback for Bizum, so it is kept as `{}` rather than omitted.
  if (methods === undefined) return undefined;

  const detached: PaymentMethods = {};

  for (const type of paymentMethodTypes) {
    const value = methods[type]?.trim();

    // Strings read from a document are primitives, so the copy owns no document state.
    if (value) detached[type] = value;
  }

  return detached;
}

/**
 * A participant record for the user, carrying their profile details (phone, payment methods,
 * avatar) as plain values that hold no references into the party-list document.
 */
export function createProfileParticipant(
  id: PartyParticipant["id"],
  name: string,
  partyList: PartyList,
): PartyParticipant {
  const participant: PartyParticipant = { id, name };
  const phone = (partyList.phone ?? "").trim();

  if (phone) participant.phone = phone;

  const paymentMethods = detachPaymentMethods(partyList.paymentMethods);

  if (paymentMethods !== undefined) participant.paymentMethods = paymentMethods;

  if (partyList.avatarId) participant.avatarId = partyList.avatarId;

  return participant;
}

/**
 * A party document created by an attempt that has not finished yet: its profile entry was
 * not stored. A retry writes the latest values into this same document instead of creating
 * another one. Nobody else knows its ID until the profile lists it.
 */
export interface PendingPartyCreation {
  handle: DocHandle<Party>;
  creatorParticipantId: PartyParticipant["id"];
  /**
   * The other people this creation added. A retry only renames or removes these, never
   * someone who joined through an invite in the meantime.
   */
  managedFriendIds: Set<PartyParticipant["id"]>;
  /** The profile name an earlier attempt wrote, which a retry may still change. */
  writtenUsername?: string;
}

export interface PendingPartyCreationRef {
  current: PendingPartyCreation | null;
}

interface PreparedPartyValues {
  partyName: string;
  symbol: string;
  description: string;
  currency: CurrencyCode;
  /** The creator's name: what they typed, or else their profile name. Never blank. */
  creatorName: string;
  otherParticipants: { id: string | undefined; name: string }[];
}

/**
 * Validates and normalizes the form values. Throws `CreatePartyValidationError`.
 * `writtenUsername` is the profile name an earlier attempt of this creation wrote: it came
 * from this form, so it is not a profile name to fall back on.
 */
function prepareValues(
  values: CreatePartyValues,
  partyList: PartyList,
  writtenUsername: string | undefined,
): PreparedPartyValues {
  const partyName = values.name.trim();
  const nameError = validatePartyTitle(partyName);

  if (nameError) throw new CreatePartyValidationError(nameError, "name");

  const description = (values.description ?? "").trim();
  const descriptionError = validatePartyDescription(description);

  if (descriptionError) throw new CreatePartyValidationError(descriptionError, "description");

  const profileName = (partyList.username ?? "").trim();

  // A profile name too long for a participant is not used; it would be rejected the same way.
  // Neither is one an earlier attempt wrote: it came from this form, and the user may have
  // cleared it since.
  const usableProfileName =
    profileName &&
    profileName !== writtenUsername &&
    validatePartyParticipantName(profileName) === null
      ? profileName
      : "";

  // Names are never shortened: cutting UTF-16 text can split an emoji, so a long name is
  // rejected instead. Everyone in the party sees this name, so it is required.
  const creatorName = (values.creatorName ?? "").trim() || usableProfileName;
  const creatorNameError = validatePartyParticipantName(creatorName);

  if (creatorNameError) throw new CreatePartyValidationError(creatorNameError, "creatorName");

  const otherParticipants = [
    ...(values.otherParticipants ?? []).map((participant) => ({
      id: participant.id,
      name: participant.name.trim(),
    })),
    ...splitParticipantNames(values.pendingParticipantName).map((name) => ({
      id: undefined,
      name,
    })),
  ].filter((participant) => participant.name.length > 0);

  for (const participant of otherParticipants) {
    const error = validatePartyParticipantName(participant.name);

    if (error) throw new CreatePartyValidationError(error, "participants");
  }

  const requestedSymbol = (values.symbol ?? "").trim();

  const symbol =
    requestedSymbol && validatePartySymbol(requestedSymbol) === null
      ? requestedSymbol
      : DEFAULT_PARTY_SYMBOL;

  return {
    partyName,
    symbol,
    description,
    currency: values.currency,
    creatorName,
    otherParticipants,
  };
}

/**
 * Writes the prepared values into a party this creation made. The people it added end up
 * exactly as listed: a retry renames, adds, and removes them to match the latest form. Anyone
 * else, such as an invitee who joined after a failed attempt, is left alone.
 *
 * Returns the IDs of the other people this creation now manages.
 */
function writePartyValues(
  doc: Party,
  prepared: PreparedPartyValues,
  creatorParticipantId: PartyParticipant["id"],
  managedFriendIds: ReadonlySet<PartyParticipant["id"]>,
  partyList: PartyList,
): Set<PartyParticipant["id"]> {
  doc.name = prepared.partyName;
  doc.symbol = prepared.symbol;
  doc.description = prepared.description;
  doc.currency = prepared.currency;

  const creator = doc.participants[creatorParticipantId];

  if (creator) {
    if (creator.name !== prepared.creatorName) creator.name = prepared.creatorName;
  } else {
    doc.participants[creatorParticipantId] = createProfileParticipant(
      creatorParticipantId,
      prepared.creatorName,
      partyList,
    );
  }

  const others = new Map<PartyParticipant["id"], string>();

  /** Whether an ID is new to this party, or already one of the people this creation added. */
  function isUsableId(id: PartyParticipant["id"]) {
    return (
      id !== creatorParticipantId &&
      !others.has(id) &&
      (managedFriendIds.has(id) || !doc.participants[id])
    );
  }

  /**
   * Someone an earlier attempt added under this name and no other entry claimed yet. Reusing
   * their ID keeps a retry from replacing a participant an invitee may already have joined as.
   */
  function findManagedIdByName(name: string, claimedIds: ReadonlySet<PartyParticipant["id"]>) {
    for (const id of managedFriendIds) {
      if (others.has(id) || claimedIds.has(id)) continue;

      if (doc.participants[id]?.name === name) return id;
    }

    return undefined;
  }

  // IDs given explicitly are claimed first, so a name match never takes one of them.
  const explicitIds = new Set(
    prepared.otherParticipants.flatMap((participant) =>
      participant.id !== undefined ? [participant.id] : [],
    ),
  );

  for (const participant of prepared.otherParticipants) {
    const id =
      participant.id !== undefined
        ? isUsableId(participant.id)
          ? participant.id
          : crypto.randomUUID()
        : (findManagedIdByName(participant.name, explicitIds) ?? crypto.randomUUID());

    others.set(id, participant.name);
  }

  for (const id of managedFriendIds) {
    if (!others.has(id)) delete doc.participants[id];
  }

  for (const [id, name] of others) {
    const existing = doc.participants[id];

    if (!existing) doc.participants[id] = { id, name };
    else if (existing.name !== name) existing.name = name;
  }

  return new Set(others.keys());
}

/**
 * Creates a party and joins it as its creator in one step: the party document holds
 * the creator and anyone else named, and the profile lists the party with the creator
 * as the user's participant, so no "who are you?" step follows.
 *
 * Both documents are flushed to storage (party first, then profile) before this resolves
 * and emits `party_created`, so a party the caller announces as created survives an
 * immediate reload.
 *
 * Throws `CreatePartyValidationError` when the name, description, or a person's name is
 * invalid, or when the creator has no name (typed or from the profile), before anything is
 * written.
 *
 * Pass a `pendingCreationRef` from interactive forms: the party is recorded there as soon
 * as it is created, so retrying after any failed flush updates that party with the latest
 * values instead of creating a duplicate.
 */
export async function createPartyAndJoin({
  repo,
  partyListHandle,
  values,
  pendingCreationRef,
}: {
  repo: Repo;
  partyListHandle: DocHandle<PartyList>;
  values: CreatePartyValues;
  pendingCreationRef?: PendingPartyCreationRef;
}): Promise<CreatedPartyResult> {
  const partyList = partyListHandle.doc();
  let pending = pendingCreationRef?.current ?? null;
  const prepared = prepareValues(values, partyList, pending?.writtenUsername);

  if (pending) {
    const attempt = pending;

    attempt.handle.change((doc) => {
      attempt.managedFriendIds = writePartyValues(
        doc,
        prepared,
        attempt.creatorParticipantId,
        attempt.managedFriendIds,
        partyList,
      );
    });
  } else {
    const creatorParticipantId = crypto.randomUUID();

    // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder before the handle is exposed.
    const handle = repo.create<Party>({
      id: "" as DocumentId,
      type: "party",
      name: prepared.partyName,
      symbol: prepared.symbol,
      description: prepared.description,
      currency: prepared.currency,
      participants: {},
      chunkRefs: [],
    });

    let managedFriendIds = new Set<PartyParticipant["id"]>();

    handle.change((doc) => {
      doc.id = handle.documentId;
      managedFriendIds = writePartyValues(
        doc,
        prepared,
        creatorParticipantId,
        managedFriendIds,
        partyList,
      );
    });

    pending = { handle, creatorParticipantId, managedFriendIds };

    // Recorded before the first flush, so a retry after any failure reuses this party.
    if (pendingCreationRef) pendingCreationRef.current = pending;
  }

  const attempt = pending;
  const partyId = attempt.handle.documentId;
  const { creatorParticipantId } = attempt;

  // The party must be stored before the profile points at it.
  await repo.flush([partyId]);

  partyListHandle.change((list) => {
    list.parties[partyId] = true;

    if (list.archivedParties) delete list.archivedParties[partyId];

    if (!list.lastUsedAt) list.lastUsedAt = {};
    list.lastUsedAt[partyId] = Date.now();

    if (!list.participantInParties) list.participantInParties = {};
    list.participantInParties[partyId] = creatorParticipantId;

    const username = (list.username ?? "").trim();

    // Fill a blank profile name, or replace the one an earlier attempt wrote.
    if (username === "" || username === attempt.writtenUsername) {
      if (username !== prepared.creatorName) list.username = prepared.creatorName;

      attempt.writtenUsername = prepared.creatorName;
    }
  });

  await repo.flush([partyListHandle.documentId]);

  if (pendingCreationRef) pendingCreationRef.current = null;

  trackEvent("party_created");

  return { partyId, creatorParticipantId };
}
