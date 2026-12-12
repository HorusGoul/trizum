import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { usePartyList } from "./usePartyList.ts";
import { createContext, use, useEffect, useState, useSyncExternalStore } from "react";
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

interface ViewingStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ViewingState;
  setState: (updater: (previous: ViewingState) => ViewingState) => void;
  clear: (partyId: PartyId) => void;
}

function createViewingStore(): ViewingStore {
  let state: ViewingState = {
    viewingAs: {},
    viewingPersonalMode: {},
    owner: {},
  };

  const listeners = new Set<() => void>();

  function emit() {
    for (const listener of listeners) listener();
  }

  function setState(updater: (previous: ViewingState) => ViewingState) {
    const next = updater(state);

    if (next === state) return;
    state = next;
    emit();
  }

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

  return {
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    setState,
    clear,
  };
}

export function useViewingState() {
  const { partyList } = usePartyList();
  const [store] = useState(createViewingStore);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  // Discard a previous identity's view even if the party is off screen during sync.
  useEffect(() => {
    for (const partyId of Object.keys(state.owner).filter(isValidDocumentId)) {
      if (
        !partyList.parties[partyId] ||
        partyList.participantInParties?.[partyId] !== state.owner[partyId]
      ) {
        store.clear(partyId);
      }
    }
  }, [partyList, state.owner, store]);

  return store;
}

export const ViewingContext = createContext<ViewingStore | null>(null);

export function useViewingParticipant() {
  const store = use(ViewingContext);

  if (!store) throw new Error("Missing ViewingAsProvider");
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { setState, clear } = store;
  const { party } = useCurrentParty();
  const currentParticipant = useCurrentParticipant();
  const partyId = party.id;

  const isStaleOwner =
    state.owner[partyId] !== undefined && state.owner[partyId] !== currentParticipant.id;

  const id = isStaleOwner ? undefined : state.viewingAs[partyId];
  const viewingParticipant = (id ? party.participants[id] : undefined) ?? currentParticipant;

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
