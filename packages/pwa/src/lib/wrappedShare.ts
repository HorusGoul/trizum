import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { domToBlob } from "modern-screenshot";
import {
  isNativeMediaShareAvailable,
  saveImageToNativeGallery,
  writeNativeShareImage,
} from "./nativeMediaShare.ts";

/**
 * Edition-agnostic DOM-to-PNG capture, share, save, and clipboard utilities for Wrapped.
 */

/** Final exported story PNG dimensions (9:16). */
export const WRAPPED_CARD_WIDTH = 1080;
export const WRAPPED_CARD_HEIGHT = 1920;

/** CSS layout dimensions of the off-screen React export stage (exact 9:16, ~phone scale). */
export const WRAPPED_STAGE_WIDTH = 405;
export const WRAPPED_STAGE_HEIGHT = 720;

/** The trizum calligraphic monogram path from `public/maskable.svg` (512×512 viewBox). */
export const TRIZUM_MARK_PATH =
  "M138.738 197.734H356.862C356.862 197.734 397.947 197.734 397.947 166.36C397.947 134.986 356.862 134.986 356.862 134.986C335.199 134.986 311.295 134.986 301.584 161.878M273.945 232.843C273.945 232.843 238.089 317.254 199.245 357.592C185.578 371.785 174.594 377.014 154.425 377.014C134.256 377.014 113.388 366.556 114.087 344.893C114.786 323.23 138.738 323.23 138.738 323.23H176.835M273.945 323.23H356.862";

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

export function getWrappedShareFileName(partyName: string, slideId: string, year: number) {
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
