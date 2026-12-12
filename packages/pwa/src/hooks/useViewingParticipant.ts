import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { usePartyList } from "./usePartyList.ts";
import { createContext, use, useState } from "react";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import { useCurrentParticipant } from "./useCurrentParticipant.ts";
import { useCurrentParty } from "./useParty.ts";

type PartyId = Party["id"];

type ParticipantId = PartyParticipant["id"];

interface ViewingState {
  viewingAs: Record<PartyId, ParticipantId>;
  viewingPersonalMode: Record<PartyId, boolean>;
  // A membership synced from another device also invalidates the old perspective.
  owner: Record<PartyId, ParticipantId>;
}

export function useViewingState() {
  const { partyList } = usePartyList();

  const [state, setState] = useState<ViewingState>({
    viewingAs: {},
    viewingPersonalMode: {},
    owner: {},
  });

  function clear(partyId: PartyId) {
    setState((previous) => {
      if (!previous.viewingAs[partyId]) return previous;
      const viewingAs = { ...previous.viewingAs };
      const viewingPersonalMode = { ...previous.viewingPersonalMode };
      const owner = { ...previous.owner };
      delete viewingAs[partyId];
      delete viewingPersonalMode[partyId];
      delete owner[partyId];

      return { viewingAs, viewingPersonalMode, owner };
    });
  }

  // Discard a previous identity's view even if the party is off screen during sync.
  for (const partyId of Object.keys(state.owner).filter(isValidDocumentId)) {
    if (
      !partyList.parties[partyId] ||
      partyList.participantInParties?.[partyId] !== state.owner[partyId]
    ) {
      clear(partyId);
    }
  }

  return { state, setState, clear };
}

export const ViewingContext = createContext<ReturnType<typeof useViewingState> | null>(null);

export function useViewingParticipant() {
  const context = use(ViewingContext);

  if (!context) throw new Error("Missing ViewingAsProvider");
  const { state, setState, clear } = context;
  const { party } = useCurrentParty();
  const currentParticipant = useCurrentParticipant();
  const partyId = party.id;
  const id = state.viewingAs[partyId];

  const viewingParticipant = party.participants[id] ?? currentParticipant;

  const isViewingAsOther = viewingParticipant.id !== currentParticipant.id;

  function setViewingParticipant(next: ParticipantId) {
    if (next === currentParticipant.id || !party.participants[next]) {
      clear(partyId);

      return;
    }

    setState((previous) => ({
      viewingAs: { ...previous.viewingAs, [partyId]: next },
      owner: { ...previous.owner, [partyId]: currentParticipant.id },
      viewingPersonalMode: {
        ...previous.viewingPersonalMode,
        [partyId]: next === viewingParticipant.id && previous.viewingPersonalMode[partyId],
      },
    }));
  }

  function setViewingPersonalMode(enabled: boolean) {
    if (!isViewingAsOther) return;
    setState((previous) => ({
      ...previous,
      viewingPersonalMode: { ...previous.viewingPersonalMode, [partyId]: enabled },
    }));
  }

  return {
    currentParticipant,
    viewingParticipant,
    isViewingAsOther,
    personalMode: isViewingAsOther
      ? state.viewingPersonalMode[partyId]
      : (currentParticipant.personalMode ?? false),
    setViewingPersonalMode,
    setViewingParticipant,
    clearViewingParticipant: () => clear(partyId),
  };
}
