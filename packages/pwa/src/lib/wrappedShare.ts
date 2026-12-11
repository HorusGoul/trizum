import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { domToBlob } from "modern-screenshot";
import {
  isNativeMediaShareAvailable,
  saveImageToNativeGallery,
  writeNativeShareImage,
} from "./nativeMediaShare.ts";

/**
 * Shared palettes, data contracts, geometry helpers, and DOM-to-PNG export for Wrapped.
 *
 * Both the live interactive story and the exported 1080×1920 share PNGs render through the
 * exact same React slide components (`WrappedSlides.tsx`), eliminating layout drift.
 */

export const WRAPPED_SLIDE_IDS = [
  "cover",
  "amounts",
  "monthsPaid",
  "monthsOwed",
  "groupMonths",
  "yearCalendar",
  "partners",
  "banker",
  "weekdays",
  "chronotype",
  "balances",
  "settled",
  "podium",
  "summary",
] as const;

export type WrappedSlideId = (typeof WRAPPED_SLIDE_IDS)[number];

export const WRAPPED_SLIDE_COUNT = WRAPPED_SLIDE_IDS.length;

/**
 * The six poster inks. Nothing in Wrapped is drawn in any other color, apart from the
 * ticker bands' tone-on-tone shades (`WRAPPED_TONES`).
 */
export const WRAPPED_INK = {
  paper: "#F6F2E9",
  ink: "#111111",
  vermilion: "#FF4422",
  lime: "#D4FF2A",
  cobalt: "#2648FF",
  pink: "#FF58B8",
} as const;

export type WrappedInkName = keyof typeof WRAPPED_INK;

const { paper, ink, vermilion, lime, cobalt, pink }: Record<WrappedInkName, string> = WRAPPED_INK;

/**
 * Tone-on-tone shades of the canvas inks, used only by the ticker-tape bands so they sink
 * into the poster instead of competing with the foreground.
 */
export const WRAPPED_TONES = {
  cobaltDeep: "#1833CC",
  cobaltLight: "#4F6BFF",
  cobaltNight: "#0B1A6B",
  vermilionDeep: "#D93214",
  vermilionLight: "#FF7E66",
  pinkDeep: "#E23A9C",
  pinkLight: "#FF9CD5",
  limeDeep: "#BBE619",
  limeDark: "#6E8A00",
} as const;

/** A diagonal ticker-tape band of expense names positioned relative to the stage. */
export interface WrappedTickerBand {
  /** `tone`: a darker strip of the canvas. `ruled`: double rules on a clear strip. */
  variant: "tone" | "ruled";
  /** Where the band's center crosses the middle of the stage, 0–1 of its height. */
  top: number;
  textColor: string;
  bandColor?: string;
  ruleColor?: string;
  /** Seconds per loop on the live slide. */
  drift: number;
  reverse?: boolean;
}

/** Degrees; negative rises to the right. */
export const WRAPPED_TICKER_ANGLE = -10;

/** Band metrics as fractions of the stage width. */
export const WRAPPED_TICKER_METRICS = {
  /** The band overhangs the stage on both sides so its ends never show when rotated. */
  overhang: 0.22,
  toneHeight: 0.072,
  ruledHeight: 0.092,
  fontSize: 0.044,
  /** Space around each ★, in ems. */
  starPadding: 0.45,
  /** Ruled band: outer rule, gap, inner rule (2px, 3px and 1.5px on a 390px stage). */
  ruleOuter: 2 / 390,
  ruleGap: 3 / 390,
  ruleInner: 1.5 / 390,
} as const;

const tones = WRAPPED_TONES;

/** The ticker bands each slide prints behind its content. Slides not listed have none. */
export const WRAPPED_TICKER_BANDS = {
  weekdays: [
    {
      variant: "tone",
      top: 0.17,
      bandColor: tones.cobaltDeep,
      textColor: tones.cobaltLight,
      drift: 28,
    },
    { variant: "ruled", top: 0.37, ruleColor: paper, textColor: paper, drift: 24, reverse: true },
    {
      variant: "tone",
      top: 0.53,
      bandColor: tones.cobaltDeep,
      textColor: tones.cobaltLight,
      drift: 30,
    },
    {
      variant: "tone",
      top: 0.87,
      bandColor: tones.cobaltDeep,
      textColor: tones.cobaltNight,
      drift: 26,
      reverse: true,
    },
  ],
  monthsPaid: [
    {
      variant: "tone",
      top: 0.34,
      bandColor: tones.vermilionDeep,
      textColor: tones.vermilionLight,
      drift: 28,
    },
    { variant: "ruled", top: 0.56, ruleColor: paper, textColor: ink, drift: 24, reverse: true },
  ],
  monthsOwed: [
    {
      variant: "tone",
      top: 0.34,
      bandColor: tones.limeDeep,
      textColor: tones.limeDark,
      drift: 28,
    },
    { variant: "ruled", top: 0.56, ruleColor: ink, textColor: ink, drift: 24, reverse: true },
  ],
  groupMonths: [
    {
      variant: "tone",
      top: 0.24,
      bandColor: tones.cobaltDeep,
      textColor: tones.cobaltLight,
      drift: 28,
    },
    { variant: "ruled", top: 0.44, ruleColor: paper, textColor: paper, drift: 24, reverse: true },
  ],
} as const satisfies Record<string, readonly WrappedTickerBand[]>;

/**
 * Repeats the names until the run is long enough to overfill a band, so even one short name
 * loops without a visible seam. `minChars` is a generous estimate of a band's width.
 */
export function getWrappedTickerRun(items: readonly string[], minChars = 96): string[] {
  const names = items.filter(Boolean);

  if (names.length === 0) return [];

  const run: string[] = [];
  let length = 0;

  while (length < minChars) {
    for (const name of names) {
      run.push(name);
      length += name.length + 3;
    }
  }

  return run;
}

export interface WrappedPalette {
  /**
   * `light`: a pale canvas (paper, lime, pink) carrying ink chrome.
   * `dark`: a bold canvas (ink, cobalt, vermilion) carrying paper chrome.
   */
  scheme: "light" | "dark";
  /** The flat poster color behind everything. */
  canvas: string;
  /** Display type printed straight on the canvas. */
  text: string;
  /** Eyebrows and other small type on the canvas. */
  eyebrow: string;
  /** Display type sits on a hard ink shadow, for paper type on a bold canvas. */
  shadowText: boolean;
  accent: string;
  secondary: string;
  tertiary: string;
}

const nightPalette: WrappedPalette = {
  scheme: "dark",
  canvas: ink,
  text: lime,
  eyebrow: paper,
  shadowText: false,
  accent: lime,
  secondary: pink,
  tertiary: cobalt,
};

const sunrisePalette: WrappedPalette = {
  scheme: "light",
  canvas: paper,
  text: ink,
  eyebrow: ink,
  shadowText: false,
  accent: vermilion,
  secondary: lime,
  tertiary: cobalt,
};

export const WRAPPED_PALETTES = {
  cover: {
    scheme: "dark",
    canvas: ink,
    text: paper,
    eyebrow: lime,
    shadowText: false,
    accent: lime,
    secondary: vermilion,
    tertiary: cobalt,
  },
  amounts: {
    scheme: "light",
    canvas: paper,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: vermilion,
    secondary: cobalt,
    tertiary: lime,
  },
  monthsPaid: {
    scheme: "dark",
    canvas: vermilion,
    text: paper,
    eyebrow: paper,
    shadowText: true,
    accent: lime,
    secondary: cobalt,
    tertiary: pink,
  },
  monthsOwed: {
    scheme: "light",
    canvas: lime,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: cobalt,
    secondary: pink,
    tertiary: vermilion,
  },
  groupMonths: {
    scheme: "dark",
    canvas: cobalt,
    text: paper,
    eyebrow: paper,
    shadowText: true,
    accent: lime,
    secondary: pink,
    tertiary: paper,
  },
  yearCalendar: {
    scheme: "light",
    canvas: paper,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: cobalt,
    secondary: vermilion,
    tertiary: lime,
  },
  partners: {
    scheme: "light",
    canvas: pink,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: lime,
    secondary: paper,
    tertiary: cobalt,
  },
  banker: {
    scheme: "light",
    canvas: lime,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: cobalt,
    secondary: pink,
    tertiary: vermilion,
  },
  weekdays: {
    scheme: "dark",
    canvas: cobalt,
    text: paper,
    eyebrow: paper,
    shadowText: true,
    accent: lime,
    secondary: pink,
    tertiary: paper,
  },
  chronotype: nightPalette,
  balances: {
    scheme: "light",
    canvas: lime,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: cobalt,
    secondary: vermilion,
    tertiary: paper,
  },
  settled: {
    scheme: "light",
    canvas: paper,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: vermilion,
    secondary: cobalt,
    tertiary: lime,
  },
  podium: {
    scheme: "light",
    canvas: pink,
    text: ink,
    eyebrow: ink,
    shadowText: false,
    accent: lime,
    secondary: cobalt,
    tertiary: paper,
  },
  summary: {
    scheme: "dark",
    canvas: ink,
    text: paper,
    eyebrow: lime,
    shadowText: false,
    accent: lime,
    secondary: vermilion,
    tertiary: pink,
  },
} satisfies Record<WrappedSlideId, WrappedPalette>;

export const WRAPPED_CHRONOTYPE_PALETTES = {
  night: nightPalette,
  sunrise: sunrisePalette,
};

/** Ink for chrome (progress, counters, pills) that reads on the palette's canvas. */
export function getWrappedChromeInk(palette: WrappedPalette): string {
  return palette.scheme === "light" ? ink : paper;
}

export interface WrappedShareRow {
  label: string;
  value: string;
}

export interface WrappedShareBar {
  label: string;
  value: number;
  /** `peak` towers in lime, `marked` is the runner-up highlight (owed month). */
  tone: "base" | "peak" | "marked";
  tag?: string;
}

export interface WrappedShareLeader {
  name: string;
  /** Starburst or count, such as ×33 or 15×. */
  badge: string;
  detail: string;
  /** Short localized "You" tag when the viewer is the leader. */
  youTag?: string;
}

export interface WrappedShareRankRow {
  rank: number;
  participantId?: string;
  name: string;
  value: string;
  ratio: number;
  /** Short localized "You" tag when this row belongs to the viewer. */
  youTag?: string;
}

export interface WrappedShareSide {
  label: string;
  /** Null when nobody spent time on this side; `empty` then explains why. */
  name: string | null;
  days: string;
  caption: string;
  empty: string;
  ratio: number;
  /** Short localized "You" tag when the viewer owns this half. */
  youTag?: string;
}

export interface WrappedSharePodiumWinner {
  rank: 1 | 2 | 3;
  participantId: string;
  name: string;
  amountLabel: string;
  youTag?: string;
}

export interface WrappedSharePodiumPerson {
  participantId: string;
  name: string;
  rank: number;
  isYou: boolean;
}

export interface WrappedShareCalendarMonth {
  label: string;
  daysInMonth: number;
  firstWeekday: number;
  activeDays: Record<number, number>;
  expenseCount: number;
}

export type WrappedShareVisual =
  | {
      kind: "cover";
      year: string;
      wordmark: string;
      partyName: string;
      symbol: string;
      ticket: string;
    }
  | {
      kind: "amounts";
      hero: { stamp: string; amount: string; lines: string[] } | null;
      minor: { label: string; amount: string; title: string } | null;
      empty: string;
    }
  | {
      kind: "userMonths";
      mode: "paid" | "owed";
      bars: WrappedShareBar[];
      sticker: string | null;
      ticket: string | null;
      empty: string;
      /** Expense names for the ticker bands behind the chart. */
      tickers?: string[];
    }
  | {
      kind: "groupMonths";
      bars: WrappedShareBar[];
      sticker: string | null;
      receiptHeader: string;
      topActive: WrappedShareRankRow[];
      empty: string;
      /** Expense names for the ticker bands behind the chart. */
      tickers?: string[];
    }
  | {
      kind: "yearCalendar";
      year: string;
      months: WrappedShareCalendarMonth[];
      headerLabel: string;
      headerBadge: string | null;
      maxDayCount: number;
      legendLess: string;
      legendMore: string;
      ticket: string | null;
      empty: string;
    }
  | {
      kind: "ranking";
      variant: "partners" | "banker";
      subtitle?: string | null;
      stamp: string | null;
      leader: WrappedShareLeader | null;
      rows: WrappedShareRankRow[];
      empty: string;
    }
  | {
      kind: "weekdays";
      bars: WrappedShareBar[];
      sticker: string | null;
      ticket: string[];
      /** Expense names for the ticker bands behind the chart. */
      tickers?: string[];
    }
  | {
      kind: "clock";
      isNight: boolean;
      hourCounts: number[];
      peakHour: number | null;
      sticker: string;
      tickets: [string, string];
      /** What was logged at the latest (or earliest) time. */
      logName: string | null;
    }
  | {
      kind: "duality";
      positive: WrappedShareSide;
      negative: WrappedShareSide;
      /** Compact personal line when the viewer is neither of the two featured leaders. */
      yourSummary: string | null;
    }
  | {
      kind: "settled";
      stamp: string;
      amount: string;
      amountLabel: string;
      /** Compact personal callout directly under the hero amount (your transfers or your balance). */
      yourSummary: string | null;
      /** Optional secondary line calling out cross-group debt transfers separately from direct paybacks. */
      crossGroupNote?: string | null;
      slip: { label: string; fromName: string; toName: string; amount: string } | null;
      /** Ranked leaderboard of who flipped across zero most in running-tab mode. */
      flipsRanking: { label: string; rows: WrappedShareRankRow[] } | null;
      sticker: string | null;
      empty: string;
    }
  | {
      kind: "podium";
      topThree: WrappedSharePodiumWinner[];
      crowd: WrappedSharePodiumPerson[];
      crewLabel: string;
      yourPosition: string | null;
      empty: string;
    }
  | {
      kind: "summary";
      title: string;
      partyName: string;
      rows: WrappedShareRow[];
      total: WrappedShareRow;
      stamp: string;
      sticker: { value: string; label: string };
      footer: string;
    };

export interface WrappedShareCard {
  slideId: WrappedSlideId;
  slideIndex: number;
  year: number;
  palette: WrappedPalette;
  eyebrow: string;
  headline: string;
  partyLabel: string;
  brand: string;
  visual: WrappedShareVisual;
  /** Plain-text version for clipboards and share sheets. */
  shareTitle: string;
  shareText: string;
}

/** Final exported story PNG dimensions (9:16). */
export const WRAPPED_CARD_WIDTH = 1080;
export const WRAPPED_CARD_HEIGHT = 1920;

/** CSS layout dimensions of the off-screen React export stage (exact 9:16, ~phone scale). */
export const WRAPPED_STAGE_WIDTH = 405;
export const WRAPPED_STAGE_HEIGHT = 720;

/** The trizum calligraphic monogram path from `public/maskable.svg` (512×512 viewBox). */
export const TRIZUM_MARK_PATH =
  "M138.738 197.734H356.862C356.862 197.734 397.947 197.734 397.947 166.36C397.947 134.986 356.862 134.986 356.862 134.986C335.199 134.986 311.295 134.986 301.584 161.878M273.945 232.843C273.945 232.843 238.089 317.254 199.245 357.592C185.578 371.785 174.594 377.014 154.425 377.014C134.256 377.014 113.388 366.556 114.087 344.893C114.786 323.23 138.738 323.23 138.738 323.23H176.835M273.945 323.23H356.862";

// Shared geometry -------------------------------------------------------------------------

/** A small deterministic PRNG, so a slide renders the same grain and barcode every time. */
export function createWrappedRandom(seed: string) {
  let state = 2166136261;

  for (const char of seed) {
    state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  }

  return () => {
    state = (state + 0x6d2b79f5) | 0;

    let value = Math.imul(state ^ (state >>> 15), 1 | state);

    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bar widths (in units) for a fake but stable barcode; even indexes are ink, odd are gaps. */
export function getWrappedBarcode(seed: string, count = 46) {
  const random = createWrappedRandom(`barcode:${seed}`);

  return Array.from({ length: count }, (_, index) => {
    const roll = random();

    if (index % 2 === 1) return roll > 0.7 ? 2 : 1;

    return roll > 0.82 ? 4 : roll > 0.55 ? 2 : 1;
  });
}

/** Alternating outer and inner points of a starburst, centered on 0,0. */
export function getStarburstPoints(points: number, outer: number, inner: number, jitter = 0) {
  const random = createWrappedRandom(`burst:${points}:${outer}`);

  return Array.from({ length: points * 2 }, (_, index) => {
    const isOuter = index % 2 === 0;
    const angle = (index / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const radius = (isOuter ? outer : inner) * (isOuter ? 1 - random() * jitter : 1);

    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });
}

/** Accepts #rrggbb; returns the same color at the given alpha. */
export function withAlpha(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);

  if (!hex) return color;

  const value = Number.parseInt(hex[1], 16);

  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

// DOM-to-PNG capture ----------------------------------------------------------------------

const CSS_URL_PATTERN = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
const fontDataUrlCache = new Map<string, Promise<string>>();
const embeddedFontCssCache = new Map<string, Promise<string | null>>();

function nextFrame() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function normalizeFontFamily(family: string) {
  return family.replace(/['"]/g, "").trim().toLowerCase();
}

function normalizeUnicodeRange(range: string) {
  return range
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/(U\+|-)0+([0-9A-F])/g, "$1$2");
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("load", () => {
      const result = reader.result;

      if (result !== null && !(result instanceof ArrayBuffer)) {
        resolve(result);
      } else {
        reject(new Error("Unexpected FileReader result for font asset"));
      }
    });
    reader.addEventListener("error", () => {
      reject(reader.error ?? new Error("Failed to read font asset"));
    });
    reader.readAsDataURL(blob);
  });
}

function fetchFontAsDataUrl(url: string): Promise<string> {
  const existing = fontDataUrlCache.get(url);

  if (existing) return existing;

  const pending = fetch(url, { cache: "force-cache" })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`Font fetch failed (${response.status}) for ${url}`);
      }

      return readBlobAsDataUrl(await response.blob());
    })
    .catch((error) => {
      fontDataUrlCache.delete(url);
      throw error;
    });

  fontDataUrlCache.set(url, pending);

  return pending;
}

function collectFontFaceRules(rules: CSSRuleList, out: CSSFontFaceRule[]) {
  for (const rule of Array.from(rules)) {
    if (typeof CSSFontFaceRule !== "undefined" && rule instanceof CSSFontFaceRule) {
      out.push(rule);
    } else if (typeof CSSGroupingRule !== "undefined" && rule instanceof CSSGroupingRule) {
      try {
        collectFontFaceRules(rule.cssRules, out);
      } catch {
        // Ignore unreadable nested rules.
      }
    }
  }
}

async function inlineFontRuleUrls(rule: CSSFontFaceRule): Promise<string> {
  const cssText = rule.cssText;
  const baseHref = rule.parentStyleSheet?.href ?? window.location.href;
  const matches = Array.from(cssText.matchAll(CSS_URL_PATTERN));

  if (matches.length === 0) return cssText;

  let result = "";
  let lastIndex = 0;

  for (const match of matches) {
    const start = match.index;
    const rawUrl = match[2];

    result += cssText.slice(lastIndex, start);

    if (rawUrl.startsWith("data:")) {
      result += match[0];
    } else {
      const resolvedUrl = new URL(rawUrl, baseHref).href;
      const dataUrl = await fetchFontAsDataUrl(resolvedUrl);

      result += `url("${dataUrl}")`;
    }

    lastIndex = start + match[0].length;
  }

  result += cssText.slice(lastIndex);

  return result;
}

async function getCachedWrappedFontCss(): Promise<string | null> {
  if (typeof document === "undefined" || !document.styleSheets) return null;

  if ("fonts" in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font loading rejects.
    }
  }

  const loadedFamilies = new Set<string>();
  const loadedSubsetKeys = new Set<string>();

  if ("fonts" in document) {
    for (const face of document.fonts) {
      if (face.status !== "loaded") continue;

      const family = normalizeFontFamily(face.family);

      if (!family) continue;

      loadedFamilies.add(family);
      loadedSubsetKeys.add(`${family}|${normalizeUnicodeRange(face.unicodeRange)}`);
    }
  }

  const cacheKey = Array.from(loadedSubsetKeys).sort().join(";");
  const cached = embeddedFontCssCache.get(cacheKey);

  if (cached) return cached;

  const pending = (async (): Promise<string | null> => {
    try {
      const allFontRules: CSSFontFaceRule[] = [];

      for (const sheet of Array.from(document.styleSheets)) {
        try {
          if (sheet.cssRules.length > 0) {
            collectFontFaceRules(sheet.cssRules, allFontRules);
          }
        } catch {
          // Ignore cross-origin stylesheets whose cssRules cannot be inspected.
        }
      }

      const urlFontRules = allFontRules.filter((rule) =>
        rule.style.getPropertyValue("src").includes("url("),
      );

      if (urlFontRules.length === 0) return null;

      let selectedRules: CSSFontFaceRule[];

      if (loadedFamilies.size > 0) {
        const matchedByFamily = new Map<string, CSSFontFaceRule[]>();
        const allByFamily = new Map<string, CSSFontFaceRule[]>();

        for (const rule of urlFontRules) {
          const family = normalizeFontFamily(rule.style.getPropertyValue("font-family"));

          if (!loadedFamilies.has(family)) continue;

          const existingAll = allByFamily.get(family) ?? [];

          existingAll.push(rule);
          allByFamily.set(family, existingAll);

          const range = normalizeUnicodeRange(rule.style.getPropertyValue("unicode-range"));

          if (!range || loadedSubsetKeys.has(`${family}|${range}`)) {
            const existingMatched = matchedByFamily.get(family) ?? [];

            existingMatched.push(rule);
            matchedByFamily.set(family, existingMatched);
          }
        }

        selectedRules = [];

        for (const [family, familyRules] of allByFamily) {
          const matched = matchedByFamily.get(family);

          selectedRules.push(...(matched && matched.length > 0 ? matched : familyRules));
        }
      } else {
        selectedRules = urlFontRules;
      }

      if (selectedRules.length === 0) return null;

      const inlinedRules = await Promise.all(selectedRules.map(inlineFontRuleUrls));

      return inlinedRules.join("\n");
    } catch {
      embeddedFontCssCache.delete(cacheKey);

      return null;
    }
  })();

  embeddedFontCssCache.set(cacheKey, pending);

  return pending;
}

/**
 * Pre-fetches and caches the inlined `@font-face` CSS used by Wrapped exports during idle time,
 * avoiding repeated Tailwind stylesheet scans and `.woff2` base64 encoding when Share opens.
 */
export function warmWrappedShareFonts() {
  void getCachedWrappedFontCss();
}

async function waitForImages(root: HTMLElement, timeoutMs = 1500) {
  const images = Array.from(root.querySelectorAll("img"));

  if (images.length === 0) return;

  const waitAll = Promise.all(
    images.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          const finish = () => resolve();

          img.addEventListener("load", finish, { once: true });
          img.addEventListener("error", finish, { once: true });
        });
      }

      try {
        await img.decode();
      } catch {
        // Ignore decode errors; screenshot capture will still proceed with available pixels.
      }
    }),
  );

  await Promise.race([
    waitAll,
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutMs);
    }),
  ]);
}

/**
 * Captures a rendered `WrappedShareStage` DOM node (`405×720`) into a crisp `1080×1920` PNG
 * Blob using `modern-screenshot`. Waits for fonts, descendant images, and two layout frames
 * so `useFitText`, `TicketStub`, and `Halftone` SVG paths finish measuring before rasterization.
 */
export async function captureWrappedShareElement(
  element: HTMLElement,
  backgroundColor: string,
): Promise<Blob> {
  const [fontCssText] = await Promise.all([getCachedWrappedFontCss(), waitForImages(element)]);

  await nextFrame();
  await nextFrame();

  const blob = await domToBlob(element, {
    width: WRAPPED_STAGE_WIDTH,
    height: WRAPPED_STAGE_HEIGHT,
    scale: WRAPPED_CARD_WIDTH / WRAPPED_STAGE_WIDTH,
    backgroundColor,
    type: "image/png",
    features: {
      copyScrollbar: false,
    },
    font: fontCssText ? { cssText: fontCssText } : { preferredFormat: "woff2" },
    onCloneEachNode(cloned) {
      if (!(cloned instanceof HTMLElement)) return;

      // Tailwind v4 `rounded-full` resolves to `calc(infinity * 1px)` which WebKit computes as
      // ~3.4e38px and breaks `box-shadow` corner rounding inside `<foreignObject>`.
      for (const prop of [
        "borderTopLeftRadius",
        "borderTopRightRadius",
        "borderBottomRightRadius",
        "borderBottomLeftRadius",
      ] as const) {
        const value = cloned.style[prop];

        if (value && Number.parseFloat(value) > 9999) {
          cloned.style[prop] = "9999px";
        }
      }
    },
  });

  if (!blob || blob.size === 0) {
    throw new Error("Captured Wrapped image was empty");
  }

  return blob;
}

export function getWrappedShareFileName(partyName: string, slideId: WrappedSlideId, year: number) {
  const slug =
    partyName
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "party";

  return `trizum-wrapped-${year}-${slug}-${slideId}.png`;
}

export type WrappedShareOutcome = "shared" | "cancelled" | "downloaded";

export type WrappedSaveOutcome = "saved-to-photos" | "downloaded";

export interface WrappedSharePlatformDeps {
  isNativePlatform: () => boolean;
  isNativeMediaShareAvailable: () => boolean;
  writeNativeShareImage: (blob: Blob, fileName: string) => Promise<string>;
  saveImageToNativeGallery: (blob: Blob, fileName: string) => Promise<void>;
  nativeShare: (options: {
    title: string;
    text: string;
    files: string[];
    dialogTitle: string;
  }) => Promise<void>;
  webShare: {
    canShare?: (data?: ShareData) => boolean;
    share?: (data?: ShareData) => Promise<void>;
  } | null;
  download: (blob: Blob, fileName: string) => void;
}

function getDefaultSharePlatformDeps(): WrappedSharePlatformDeps {
  return {
    isNativePlatform: () => Capacitor.isNativePlatform(),
    isNativeMediaShareAvailable,
    writeNativeShareImage,
    saveImageToNativeGallery,
    nativeShare: async (options) => {
      await Share.share(options);
    },
    webShare: typeof navigator === "undefined" ? null : navigator,
    download: downloadWrappedImage,
  };
}

function isCancellationError(error: Error | null): boolean {
  if (!error) return false;

  if (error.name === "AbortError") return true;

  const message = error.message.toLowerCase();

  return message.includes("cancel") || message.includes("dismissed");
}

/**
 * Shares a rendered Wrapped PNG using the platform's native share sheet:
 * - Capacitor native (Android/iOS): writes a temporary cache file and invokes `@capacitor/share`.
 * - Web: uses the Web Share API (`navigator.share`) when file sharing is supported.
 * - Desktop web fallback: downloads the PNG so the user can attach it manually.
 */
export async function shareWrappedImage(
  {
    blob,
    fileName,
    title,
    text,
  }: {
    blob: Blob;
    fileName: string;
    title: string;
    text: string;
  },
  overrides?: Partial<WrappedSharePlatformDeps>,
): Promise<WrappedShareOutcome> {
  const deps = { ...getDefaultSharePlatformDeps(), ...overrides };

  if (deps.isNativePlatform()) {
    if (!deps.isNativeMediaShareAvailable()) {
      throw new Error("Native media sharing is unavailable in this app build");
    }

    const fileUri = await deps.writeNativeShareImage(blob, fileName);

    try {
      await deps.nativeShare({
        title,
        text,
        files: [fileUri],
        dialogTitle: title,
      });

      return "shared";
    } catch (error) {
      if (isCancellationError(error instanceof Error ? error : null)) {
        return "cancelled";
      }

      throw error;
    }
  }

  const file = new File([blob], fileName, { type: "image/png" });

  if (deps.webShare?.canShare?.({ files: [file] }) && deps.webShare.share) {
    try {
      await deps.webShare.share({ files: [file], title, text });

      return "shared";
    } catch (error) {
      if (isCancellationError(error instanceof Error ? error : null)) {
        return "cancelled";
      }

      throw error;
    }
  }

  deps.download(blob, fileName);

  return "downloaded";
}

/**
 * Saves a rendered Wrapped PNG to the device:
 * - Capacitor native (Android/iOS): saves directly to the system Photos/Gallery (`Pictures/trizum` on Android, Photos on iOS).
 * - Web: triggers a browser file download.
 */
export async function saveWrappedImage(
  {
    blob,
    fileName,
  }: {
    blob: Blob;
    fileName: string;
  },
  overrides?: Partial<WrappedSharePlatformDeps>,
): Promise<WrappedSaveOutcome> {
  const deps = { ...getDefaultSharePlatformDeps(), ...overrides };

  if (deps.isNativePlatform()) {
    if (!deps.isNativeMediaShareAvailable()) {
      throw new Error("Native gallery saving is unavailable in this app build");
    }

    await deps.saveImageToNativeGallery(blob, fileName);

    return "saved-to-photos";
  }

  deps.download(blob, fileName);

  return "downloaded";
}

export function downloadWrappedImage(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // Let the download start before releasing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Copies text when the clipboard is available. Resolves false instead of throwing. */
export async function copyWrappedText(text: string) {
  try {
    if (!navigator.clipboard?.writeText) return false;

    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
}
