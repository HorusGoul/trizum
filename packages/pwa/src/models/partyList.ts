import { PARTY_LIST_ID_STORAGE_KEY, preferences } from "#src/lib/storage.ts";
import type { PaymentMethods } from "./paymentMethod.ts";
import {
  isValidDocumentId,
  type Repo,
  type DocumentId,
  type DocHandle,
} from "@automerge/automerge-repo/slim";
import { isTelemetryId } from "@trizum/analytics";
import type { SupportedLocale } from "#src/lib/locales.js";
import type { Party, PartyParticipant } from "./party";

/** The party list this tab is using, once it is known. */
let activePartyListId: DocumentId | undefined;
const PARTY_LIST_ID_CHANGED_EVENT = "trizum:party-list-id-changed";

export interface PartyList {
  id: DocumentId;
  type: "partyList";
  username: string;
  phone: string;
  paymentMethods?: PaymentMethods;
  avatarId?: DocumentId | null;
  locale?: SupportedLocale;
  openLastPartyOnLaunch?: boolean;
  /**
   * @deprecated Amount fields always open the calculator. Older documents may still store this
   * setting; nothing reads or writes it.
   */
  autoOpenCalculator?: boolean;
  usageAnalyticsEnabled?: boolean;
  /** Random, synced pseudonym; unrelated to the shareable document ID. */
  telemetryId?: string;
  premiumBannerDismissed?: boolean;
  hue?: number;
  lastOpenedPartyId?: DocumentId | null;
  parties: Record<Party["id"], true | undefined>;
  pinnedParties?: Record<Party["id"], true | undefined>;
  archivedParties?: Record<Party["id"], true | undefined>;
  lastUsedAt?: Record<Party["id"], number | undefined>;
  participantInParties: Record<Party["id"], PartyParticipant["id"]>;
}

export function ensureTelemetryId(handle: DocHandle<PartyList>): string {
  const existing = handle.doc().telemetryId;

  if (isTelemetryId(existing)) return existing;
  const generated = crypto.randomUUID();
  handle.change((doc) => {
    if (!isTelemetryId(doc.telemetryId)) doc.telemetryId = generated;
  });

  return handle.doc().telemetryId!;
}

function createPartyListHandle(repo: Repo) {
  // Can't explicity set `locale: undefined` because of automerge...
  // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder before the handle is exposed.
  const handle = repo.create<PartyList>({
    id: "" as DocumentId,
    type: "partyList",
    username: "",
    phone: "",
    parties: {},
    pinnedParties: {},
    archivedParties: {},
    lastUsedAt: {},
    participantInParties: {},
  });

  handle.change((doc) => (doc.id = handle.documentId));

  activePartyListId = handle.documentId;
  preferences.setItem(PARTY_LIST_ID_STORAGE_KEY, handle.documentId);

  return handle;
}

export async function getPartyListHandle(repo: Repo) {
  const id = preferences.getItem(PARTY_LIST_ID_STORAGE_KEY);

  if (id && isValidDocumentId(id)) {
    try {
      return await repo.find<PartyList>(id);
    } catch {
      // Fall back to a fresh party list if the existing handle cannot be
      // recovered from local storage.
    }
  }

  return createPartyListHandle(repo);
}

export function getPartyListId(repo: Repo) {
  const id = preferences.getItem(PARTY_LIST_ID_STORAGE_KEY);

  if (id && isValidDocumentId(id)) {
    return id;
  }

  return createPartyListHandle(repo).documentId;
}

/**
 * The party list this tab is using. It follows a switch made in this tab, and not one made
 * in another tab: an open tab stays on the list that admitted it.
 */
export function getActivePartyListId(repo: Repo) {
  // With the stored id gone, as after local data was cleared, there is no list to stay on.
  if (!activePartyListId || preferences.getItem(PARTY_LIST_ID_STORAGE_KEY) === null) {
    activePartyListId = getPartyListId(repo);
  }

  return activePartyListId;
}

export function setPartyListId(id: DocumentId) {
  activePartyListId = id;
  preferences.setItem(PARTY_LIST_ID_STORAGE_KEY, id);
  window.dispatchEvent(new CustomEvent<DocumentId>(PARTY_LIST_ID_CHANGED_EVENT, { detail: id }));
}

export function subscribeToPartyListId(onPartyListIdChanged: (partyListId: DocumentId) => void) {
  function handlePartyListIdChanged(event: Event) {
    // SAFETY: Only dispatchPartyListIdChanged emits this named event, with a DocumentId in CustomEvent.detail.
    onPartyListIdChanged((event as CustomEvent<DocumentId>).detail);
  }

  window.addEventListener(PARTY_LIST_ID_CHANGED_EVENT, handlePartyListIdChanged);

  return () => {
    window.removeEventListener(PARTY_LIST_ID_CHANGED_EVENT, handlePartyListIdChanged);
  };
}
