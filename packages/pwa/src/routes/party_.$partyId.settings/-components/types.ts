import type { DraftFriend } from "#src/components/FriendRows.tsx";
import type { PartyParticipant } from "#src/models/party.js";

export interface PartyDetailsFormValues {
  name: string;
  symbol: string;
  description: string;
}

export interface PartyParticipantsFormValues {
  participants: PartyParticipant[];
  friends: DraftFriend[];
}
