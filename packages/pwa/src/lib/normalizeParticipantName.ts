export function normalizeParticipantName(name: string) {
  return name
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/['’.-]+/g, " ")
    .replace(/\s+/g, " ");
}
