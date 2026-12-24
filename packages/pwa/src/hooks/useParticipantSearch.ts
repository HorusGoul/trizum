import { useState } from "react";
import { normalizeParticipantName } from "#src/lib/normalizeParticipantName.ts";

export function useParticipantSearch<T extends { name: string }>(participants: T[]) {
  const [query, setQuery] = useState("");
  const showSearch = participants.length > 6;
  const term = showSearch ? normalizeParticipantName(query) : "";

  const visible = term
    ? participants.filter((person) => normalizeParticipantName(person.name).includes(term))
    : participants;

  return { query, setQuery, showSearch, visible };
}
