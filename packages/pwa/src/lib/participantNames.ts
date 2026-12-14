import type { PartyParticipant } from "#src/models/party.ts";

export function normalizeParticipantName(name: string) {
  return name
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/['’.-]+/g, " ")
    .replace(/\s+/g, " ");
}

/** Number namesakes in the full list so filtering never changes their labels. */
export function getDuplicateParticipantNumbers(participants: PartyParticipant[]) {
  const groups = new Map<string, string[]>();

  for (const participant of participants) {
    if (participant.isArchived) continue;

    const name = normalizeParticipantName(participant.name);
    const group = groups.get(name);

    if (group) group.push(participant.id);
    else groups.set(name, [participant.id]);
  }

  const numbers = new Map<string, number>();

  for (const group of groups.values()) {
    if (group.length > 1) group.forEach((id, index) => numbers.set(id, index + 1));
  }

  return numbers;
}
