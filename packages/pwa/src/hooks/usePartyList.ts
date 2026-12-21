import { useEffect, useSyncExternalStore } from "react";
import {
  getActivePartyListId,
  subscribeToPartyListId,
  type PartyList,
} from "#src/models/partyList.js";
import type { DocHandle, DocumentId } from "@automerge/automerge-repo/slim";
import type { Party, PartyParticipant } from "#src/models/party.js";
import {
  documentCache,
  handleCache,
  useSuspenseDocument,
} from "#src/lib/automerge/suspense-hooks.js";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { getBrowserLocale, setLocale } from "#src/lib/i18n.js";
import { defaultThemeHue, setThemeHue } from "@trizum/ui/theme";

function ensurePinnedParties(list: PartyList) {
  if (!list.pinnedParties) {
    list.pinnedParties = {};
  }

  return list.pinnedParties;
}

function ensureArchivedParties(list: PartyList) {
  if (!list.archivedParties) {
    list.archivedParties = {};
  }

  return list.archivedParties;
}

function ensureLastUsedAt(list: PartyList) {
  if (!list.lastUsedAt) {
    list.lastUsedAt = {};
  }

  return list.lastUsedAt;
}

export function usePartyListDocument() {
  const repo = useRepo();

  // Read from the store, not copied into state: a screen kept alive while hidden stops
  // listening, and must pick up a profile switched meanwhile when it is shown again.
  const partyListId = useSyncExternalStore<DocumentId>(subscribeToPartyListId, () =>
    getActivePartyListId(repo),
  );

  const [partyList, partyListHandle] = useSuspenseDocument<PartyList>(partyListId, {
    required: true,
  });

  return { repo, partyList, partyListHandle };
}

export function usePartyList() {
  const { repo, partyList, partyListHandle } = usePartyListDocument();
  useEffect(() => {
    setLocale(partyList.locale ?? getBrowserLocale());
  }, [partyList.locale]);

  useEffect(() => {
    setThemeHue(partyList.hue ?? defaultThemeHue);
  }, [partyList.hue]);

  function addPartyToList(partyId: Party["id"], participantId: PartyParticipant["id"]) {
    partyListHandle.change((list) => {
      list.parties[partyId] = true;
      delete ensureArchivedParties(list)[partyId];
      ensureLastUsedAt(list)[partyId] = Date.now();

      if (!list.participantInParties) {
        list.participantInParties = {};
      }

      list.participantInParties[partyId] = participantId;
    });
  }

  function removeParty(partyId: Party["id"]) {
    // TODO: mark for deletion during next boot

    partyListHandle.change((list) => {
      delete list.parties[partyId];
      delete ensurePinnedParties(list)[partyId];
      delete ensureArchivedParties(list)[partyId];
      delete ensureLastUsedAt(list)[partyId];

      if (list.lastOpenedPartyId === partyId) {
        list.lastOpenedPartyId = null;
      }

      if (!list.participantInParties) {
        return;
      }

      delete list.participantInParties[partyId];
    });
  }

  function setLastOpenedPartyId(partyId: Party["id"] | null) {
    partyListHandle.change((list) => {
      list.lastOpenedPartyId = partyId;

      if (!partyId) {
        return;
      }

      ensureLastUsedAt(list)[partyId] = Date.now();
    });
  }

  function setPartyPinned(partyId: Party["id"], pinned: boolean) {
    partyListHandle.change((list) => {
      const pinnedParties = ensurePinnedParties(list);
      const archivedParties = ensureArchivedParties(list);

      if (pinned) {
        if (archivedParties[partyId]) {
          return;
        }

        pinnedParties[partyId] = true;

        return;
      }

      delete pinnedParties[partyId];
    });
  }

  function setPartyArchived(partyId: Party["id"], archived: boolean) {
    partyListHandle.change((list) => {
      const archivedParties = ensureArchivedParties(list);
      const pinnedParties = ensurePinnedParties(list);

      if (archived) {
        archivedParties[partyId] = true;
        delete pinnedParties[partyId];

        if (list.lastOpenedPartyId === partyId) {
          list.lastOpenedPartyId = null;
        }

        return;
      }

      delete archivedParties[partyId];
    });
  }

  function updateSettings(
    values: Partial<
      Pick<
        PartyList,
        | "username"
        | "phone"
        | "paymentMethods"
        | "avatarId"
        | "locale"
        | "openLastPartyOnLaunch"
        | "hue"
      >
    >,
  ) {
    partyListHandle.change((list) => {
      if (values.username !== undefined) list.username = values.username;

      if (values.phone !== undefined) list.phone = values.phone;

      if (values.paymentMethods !== undefined) list.paymentMethods = values.paymentMethods;

      if (values.avatarId !== undefined) list.avatarId = values.avatarId;

      if ("locale" in values) {
        if (values.locale) list.locale = values.locale;
        else delete list["locale"];
      }

      if (values.openLastPartyOnLaunch !== undefined)
        list.openLastPartyOnLaunch = values.openLastPartyOnLaunch;

      if (values.hue !== undefined) list.hue = values.hue;
    });

    if (
      values.phone !== undefined ||
      values.paymentMethods !== undefined ||
      values.avatarId !== undefined
    ) {
      void updateAllParties();
    }

    async function updateAllParties() {
      // Update all participants in all parties
      const partyList = partyListHandle.doc();

      if (!partyList) {
        return;
      }

      await Promise.all(
        Object.keys(partyList.participantInParties).map(async (partyId) => {
          // SAFETY: These keys come from the party-list map keyed by DocumentId; Object.keys erases that branded key type.
          const party = await documentCache.readAsync(repo, partyId as DocumentId);

          if (!party) {
            return;
          }

          // SAFETY: This ID comes from the party-list membership map and identifies a Party; the shared cache erases document types.
          const partyHandle = (await handleCache.readAsync(repo, partyId as DocumentId)) as
            | DocHandle<Party>
            | undefined;

          if (!partyHandle) {
            return;
          }

          partyHandle.change((doc) => {
            // SAFETY: partyId is a key enumerated from this same DocumentId-keyed membership map.
            const participantId = partyList.participantInParties[partyId as DocumentId];
            const participant = doc.participants[participantId];

            if (!participant) {
              return;
            }

            if (values.phone !== undefined) participant.phone = values.phone;

            if (values.paymentMethods !== undefined)
              participant.paymentMethods = values.paymentMethods;

            if (values.avatarId !== undefined) participant.avatarId = values.avatarId;
          });
        }),
      );
    }
  }

  // Inline preferences have no Save step or navigation delay before the app can close.
  async function savePreference(values: Pick<PartyList, "locale" | "openLastPartyOnLaunch">) {
    updateSettings(values);
    await repo.flush([partyListHandle.documentId]);
  }

  function dismissPremiumBanner() {
    partyListHandle.change((list) => {
      list.premiumBannerDismissed = true;
    });
  }

  function setUsageAnalyticsEnabled(value: boolean) {
    partyListHandle.change((list) => {
      list.usageAnalyticsEnabled = value;
    });
  }

  return {
    partyList,
    partyListHandle,
    addPartyToList,
    removeParty,
    updateSettings,
    savePreference,
    setLastOpenedPartyId,
    setPartyPinned,
    setPartyArchived,
    setUsageAnalyticsEnabled,
    dismissPremiumBanner,
  };
}
