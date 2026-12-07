import { t } from "@lingui/core/macro";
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
  /** The creator's name in this party. Blank falls back to the profile name, then "Me". */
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
  partyName: string;
  symbol: string;
  participantCount: number;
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

/**
 * The error for an optional participant name, or `null` when it is blank or valid. Names are
 * never shortened: cutting UTF-16 text can split an emoji, so a long name is rejected instead.
 */
export function getOptionalParticipantNameError(name: string): string | null {
  return name.trim() ? validatePartyParticipantName(name) : null;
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
 * Creates a party and joins it as its creator in one step: the party document holds
 * the creator and anyone else named, and the profile lists the party with the creator
 * as the user's participant, so no "who are you?" step follows.
 *
 * Both documents are flushed to storage, party first, before it resolves, so a party the
 * caller announces as created survives an immediate reload.
 *
 * Throws `CreatePartyValidationError` when the name, description, or a person's name is
 * invalid, before anything is written.
 */
export interface PendingPartyCreation {
  result: CreatedPartyResult;
  typedCreatorName: string;
}

export interface PendingPartyCreationRef {
  current: PendingPartyCreation | null;
}

/**
 * Creates a party and joins the creator in one step, so they never hit the "Who are you?"
 * screen. Both documents are flushed to storage (party first, then profile) before this
 * resolves and emits `party_created`.
 *
 * Pass a `pendingCreationRef` from interactive forms so retrying after a failed profile
 * flush reuses the already-flushed party instead of creating a duplicate.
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
  const resumed = pendingCreationRef?.current ?? null;
  let result: CreatedPartyResult;
  let typedCreatorName: string;

  if (resumed) {
    result = resumed.result;
    typedCreatorName = resumed.typedCreatorName;
  } else {
    const partyName = values.name.trim();
    const nameError = validatePartyTitle(partyName);

    if (nameError) throw new CreatePartyValidationError(nameError, "name");

    const description = (values.description ?? "").trim();
    const descriptionError = validatePartyDescription(description);

    if (descriptionError) throw new CreatePartyValidationError(descriptionError, "description");

    typedCreatorName = (values.creatorName ?? "").trim();
    const creatorNameError = getOptionalParticipantNameError(typedCreatorName);

    if (creatorNameError) throw new CreatePartyValidationError(creatorNameError, "creatorName");

    const otherNames = [
      ...(values.otherParticipants ?? []).map((participant) => ({
        id: participant.id,
        name: participant.name.trim(),
      })),
      ...splitParticipantNames(values.pendingParticipantName).map((name) => ({
        id: undefined,
        name,
      })),
    ].filter((participant) => participant.name.length > 0);

    for (const participant of otherNames) {
      const error = validatePartyParticipantName(participant.name);

      if (error) throw new CreatePartyValidationError(error, "participants");
    }

    const requestedSymbol = (values.symbol ?? "").trim();

    const symbol =
      requestedSymbol && validatePartySymbol(requestedSymbol) === null
        ? requestedSymbol
        : DEFAULT_PARTY_SYMBOL;

    const partyList = partyListHandle.doc();
    const profileName = partyList.username.trim();

    // A profile name too long for a participant is not used; it would be rejected the same way.
    const usableProfileName =
      profileName && validatePartyParticipantName(profileName) === null ? profileName : "";

    const creatorName = typedCreatorName || usableProfileName || t`Me`;
    const creatorParticipantId = crypto.randomUUID();

    const participants: Party["participants"] = {
      [creatorParticipantId]: createProfileParticipant(
        creatorParticipantId,
        creatorName,
        partyList,
      ),
    };

    for (const participant of otherNames) {
      const id =
        participant.id && !(participant.id in participants) ? participant.id : crypto.randomUUID();

      participants[id] = { id, name: participant.name };
    }

    // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder before the handle is exposed.
    const handle = repo.create<Party>({
      id: "" as DocumentId,
      type: "party",
      name: partyName,
      symbol,
      description,
      currency: values.currency,
      participants,
      chunkRefs: [],
    });

    const partyId = handle.documentId;

    handle.change((doc) => {
      doc.id = partyId;
    });

    // The party must be stored before the profile points at it.
    await repo.flush([partyId]);

    result = {
      partyId,
      creatorParticipantId,
      partyName,
      symbol,
      participantCount: Object.keys(participants).length,
    };

    if (pendingCreationRef) {
      pendingCreationRef.current = { result, typedCreatorName };
    }
  }

  partyListHandle.change((list) => {
    list.parties[result.partyId] = true;

    if (list.archivedParties) delete list.archivedParties[result.partyId];

    if (!list.lastUsedAt) list.lastUsedAt = {};
    list.lastUsedAt[result.partyId] = Date.now();

    if (!list.participantInParties) list.participantInParties = {};
    list.participantInParties[result.partyId] = result.creatorParticipantId;

    if (typedCreatorName && list.username.trim() === "") {
      list.username = typedCreatorName;
    }
  });

  await repo.flush([partyListHandle.documentId]);

  if (pendingCreationRef) {
    pendingCreationRef.current = null;
  }

  trackEvent("party_created");

  return result;
}
