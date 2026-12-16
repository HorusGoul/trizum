import { normalizeParticipantName } from "#src/lib/normalizeParticipantName.ts";
import type { PartyParticipant } from "#src/models/party.ts";

/** Number namesakes in the full list so filtering never changes their labels. */
export function getDuplicateParticipantNumbers(
  participants: Pick<PartyParticipant, "id" | "name" | "isArchived" | "importedAlias">[],
) {
  // Only names actually numbered by the importer share the original alias.
  // Map by displayed name so a later exact duplicate still joins the same group.
  const aliases = new Map<string, string>();

  for (const { name, importedAlias, isArchived } of participants) {
    if (!isArchived && importedAlias) {
      aliases.set(normalizeParticipantName(name), normalizeParticipantName(importedAlias));
    }
  }

  const groups = new Map<string, string[]>();

  for (const participant of participants) {
    if (participant.isArchived) continue;

    const name = normalizeParticipantName(participant.name);
    const key = aliases.get(name) ?? name;
    const group = groups.get(key);

    if (group) group.push(participant.id);
    else groups.set(key, [participant.id]);
  }

  const numbers = new Map<string, number>();

  for (const group of groups.values()) {
    if (group.length > 1) group.forEach((id, index) => numbers.set(id, index + 1));
  }

  return numbers;
}
