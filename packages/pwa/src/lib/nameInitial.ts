/**
 * The first grapheme of a string, for browsers without `Intl.Segmenter`: a flag (a pair of
 * regional indicators), or a character with its combining marks, variation selectors, skin
 * tones, zero-width-joined characters, and Indic conjuncts.
 */
const firstGraphemePattern =
  /^(?:\p{Regional_Indicator}{2}|\P{M}(?:[\p{M}\p{Emoji_Modifier}]*(?:\u200D\P{M}|[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA\u1039\u17D2]\p{L}))*[\p{M}\p{Emoji_Modifier}]*)/u;

/**
 * The first character a reader sees in `name`, uppercased. Splits by grapheme, so an emoji,
 * a flag, or an accented letter is never cut in half.
 */
export function getNameInitial(name: string): string {
  const trimmed = name.trim();

  if (!trimmed) return "";

  // Not every supported browser has `Intl.Segmenter`.
  const Segmenter: typeof Intl.Segmenter | undefined = Intl.Segmenter;

  if (Segmenter) {
    const [first] = new Segmenter(undefined, { granularity: "grapheme" }).segment(trimmed);

    if (first) return first.segment.toLocaleUpperCase();
  }

  const first = firstGraphemePattern.exec(trimmed)?.[0] ?? Array.from(trimmed)[0] ?? "";

  return first.toLocaleUpperCase();
}
