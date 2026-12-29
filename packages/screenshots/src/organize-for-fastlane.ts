/**
 * Organizes screenshots from the screenshots package into fastlane's expected format.
 *
 * Input structure (from screenshots package):
 *   screenshots/{locale}/{device}/{NN}-{name}.png or {name}.{suffix}.png
 *
 * Output structure for iOS (for fastlane deliver):
 *   {output_dir}/{app_store_locale}/{device_frame}-{index}_{name}.png
 *
 * Output structure for Android (for fastlane supply):
 *   {output_dir}/{play_store_locale}/images/phoneScreenshots/{index}_{name}.png
 *
 * Usage:
 *   vp run organize:fastlane --platform ios --output ../mobile/ios/App/fastlane/screenshots
 *   vp run organize:fastlane --platform android --output ../mobile/android/fastlane/metadata/android
 */

import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { FEATURE_GRAPHICS_DIR } from "./feature-graphic.ts";
import { configureScreenshotsLogging, getLogger } from "./log.ts";
import { STORE_SCREENSHOT_ORDER } from "./store-design.ts";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const SCREENSHOTS_DIR = path.resolve(ROOT_DIR, "screenshots");

configureScreenshotsLogging();

const logger = getLogger("organizeForFastlane");

type Platform = "ios" | "android";

// Map from our locale codes to App Store Connect locale codes
const IOS_LOCALE_MAPPING = {
  en: ["en-US", "en-GB", "en-AU", "en-CA"],
  es: ["es-ES", "es-MX"],
} satisfies Record<string, string[]>;

// Map from our locale codes to Google Play Store locale codes
const ANDROID_LOCALE_MAPPING = {
  en: ["en-US"],
  es: ["es-ES"],
} satisfies Record<string, string[]>;

// Map from our device folders to App Store Connect device frame names
// Based on: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications
// Fastlane uses human-readable names in screenshot filenames
const IOS_DEVICE_FRAME_MAPPING = {
  // iPhone (1320×2868)
  "iphone-6.9": "iPhone",
  // iPad (2064×2752) - Required if app runs on iPad
  "ipad-13": "iPad",
  // Skip android and desktop for iOS fastlane
  android: null,
  "android-tablet": null,
} satisfies Record<string, string | null>;

// Map from our device folders to Android screenshot types
// Android uses specific folder names for different device types:
// - phoneScreenshots: Phone screenshots
// - sevenInchScreenshots: 7" tablet screenshots
// - tenInchScreenshots: 10" tablet screenshots
// - tvScreenshots: TV screenshots
// - wearScreenshots: Wear OS screenshots
const ANDROID_DEVICE_MAPPING = {
  android: ["phoneScreenshots"],
  "android-tablet": ["sevenInchScreenshots", "tenInchScreenshots"],
  // Skip iOS-specific devices
  "iphone-6.9": null,
  "ipad-13": null,
} satisfies Record<string, string[] | null>;

export interface OrganizeScreenshotsOptions {
  platform: Platform;
  output: string;
  clean: boolean;
  featureGraphicsDirectory?: string;
  screenshotsDirectory?: string;
}

function parseOptions(): OrganizeScreenshotsOptions {
  const { values } = parseArgs({
    options: {
      platform: {
        type: "string",
        short: "p",
        default: "ios",
      },
      output: {
        type: "string",
        short: "o",
      },
      clean: {
        type: "boolean",
        default: true,
      },
    },
  });

  if (!values.output) {
    logger.error("Missing required --output argument");
    logger.error("Usage: vp run organize:fastlane --platform <ios|android> --output <path>");
    process.exit(1);
  }

  const platform = values.platform;

  if (platform !== "ios" && platform !== "android") {
    logger.error('Invalid platform; expected "ios" or "android"');
    process.exit(1);
  }

  return {
    platform,
    output: values.output,
    clean: values.clean ?? true,
  };
}

async function getScreenshotFiles(
  screenshotsDirectory: string,
  locale: string,
  device: string,
): Promise<string[]> {
  const deviceDir = path.join(screenshotsDirectory, locale, device);

  try {
    const files = await readdir(deviceDir);

    return files.filter((f) => f.endsWith(".png"));
  } catch {
    return [];
  }
}

function screenshotName(filename: string): string {
  // Fastlane assigns its own index to both numbered releases and unnumbered drafts.
  return filename.split(".")[0].replace(/^\d+-/, "");
}

function getScreenshotIndex(filename: string): number {
  const prefix = /^(\d+)-/.exec(filename);

  if (prefix) return Number(prefix[1]) - 1;

  // Extract the name from filename (e.g., "expense-log.portrait.png" -> "expense-log")
  const name = filename.split(".")[0];
  const index = STORE_SCREENSHOT_ORDER.findIndex((entry) => entry === name);

  return index === -1 ? 999 : index;
}

export function compareScreenshotFilenames(a: string, b: string): number {
  const orderDifference = getScreenshotIndex(a) - getScreenshotIndex(b);

  return orderDifference || (a < b ? -1 : a > b ? 1 : 0);
}

async function organizeForIOS(
  screenshotsDirectory: string,
  outputDir: string,
  locales: string[],
): Promise<void> {
  for (const locale of locales) {
    const appStoreLocales = hasMappingKey(IOS_LOCALE_MAPPING, locale)
      ? IOS_LOCALE_MAPPING[locale]
      : undefined;

    if (!appStoreLocales) {
      logger.warning("Unknown locale {locale}; skipping", { locale });
      continue;
    }

    // Get all devices for this locale
    const localeDir = path.join(screenshotsDirectory, locale);
    const devices = await readdir(localeDir);

    for (const device of devices) {
      const deviceFrame = hasMappingKey(IOS_DEVICE_FRAME_MAPPING, device)
        ? IOS_DEVICE_FRAME_MAPPING[device]
        : undefined;

      if (deviceFrame === null) {
        logger.info("Skipping {locale}/{device}; not for iOS", {
          locale,
          device,
        });
        continue;
      }

      if (deviceFrame === undefined) {
        logger.warning("Unknown device {device}; skipping", { device, locale });
        continue;
      }

      const files = await getScreenshotFiles(screenshotsDirectory, locale, device);

      if (files.length === 0) {
        logger.warning("No screenshots found for {locale}/{device}", {
          locale,
          device,
        });
        continue;
      }

      // Sort files by screenshot order
      files.sort(compareScreenshotFilenames);

      // Copy files to each App Store locale
      for (const appStoreLocale of appStoreLocales) {
        const localeOutputDir = path.join(outputDir, appStoreLocale);
        await mkdir(localeOutputDir, { recursive: true });

        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const name = screenshotName(file);
          const index = i + 1; // 1-based index

          // Format: "iPhone-1_expense-log.png"
          const outputFilename = `${deviceFrame}-${index}_${name}.png`;
          const inputPath = path.join(screenshotsDirectory, locale, device, file);
          const outputPath = path.join(localeOutputDir, outputFilename);

          await copyFile(inputPath, outputPath);
          logger.info("Copied screenshot to iOS output", {
            locale,
            device,
            file,
            appStoreLocale,
            outputFilename,
          });
        }
      }
    }
  }
}

async function organizeForAndroid(
  screenshotsDirectory: string,
  featureGraphicsDirectory: string,
  outputDir: string,
  locales: string[],
): Promise<void> {
  for (const locale of locales) {
    const playStoreLocales = hasMappingKey(ANDROID_LOCALE_MAPPING, locale)
      ? ANDROID_LOCALE_MAPPING[locale]
      : undefined;

    if (!playStoreLocales) {
      logger.warning("Unknown locale {locale}; skipping", { locale });
      continue;
    }

    for (const playStoreLocale of playStoreLocales) {
      const imagesOutputDir = path.join(outputDir, playStoreLocale, "images");
      await mkdir(imagesOutputDir, { recursive: true });
      await copyFile(
        path.resolve(featureGraphicsDirectory, locale, "featureGraphic.png"),
        path.join(imagesOutputDir, "featureGraphic.png"),
      );
      logger.info("Copied feature graphic to Android output", { locale, playStoreLocale });
    }

    // Get all devices for this locale
    const localeDir = path.join(screenshotsDirectory, locale);
    const devices = await readdir(localeDir);

    for (const device of devices) {
      const screenshotTypes = hasMappingKey(ANDROID_DEVICE_MAPPING, device)
        ? ANDROID_DEVICE_MAPPING[device]
        : undefined;

      if (screenshotTypes === null) {
        logger.info("Skipping {locale}/{device}; not for Android", {
          locale,
          device,
        });
        continue;
      }

      if (screenshotTypes === undefined) {
        logger.warning("Unknown device {device}; skipping", { device, locale });
        continue;
      }

      const files = await getScreenshotFiles(screenshotsDirectory, locale, device);

      if (files.length === 0) {
        logger.warning("No screenshots found for {locale}/{device}", {
          locale,
          device,
        });
        continue;
      }

      // Sort files by screenshot order
      files.sort(compareScreenshotFilenames);

      // Copy files to each Play Store locale and screenshot type
      for (const playStoreLocale of playStoreLocales) {
        for (const screenshotType of screenshotTypes) {
          // Android structure: {locale}/images/{screenshotType}/
          const screenshotsOutputDir = path.join(
            outputDir,
            playStoreLocale,
            "images",
            screenshotType,
          );

          await mkdir(screenshotsOutputDir, { recursive: true });

          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const name = screenshotName(file);
            const index = i + 1; // 1-based index

            // Android format: "1_expense-log.png" (simple numbering)
            const outputFilename = `${index}_${name}.png`;
            const inputPath = path.join(screenshotsDirectory, locale, device, file);
            const outputPath = path.join(screenshotsOutputDir, outputFilename);

            await copyFile(inputPath, outputPath);
            logger.info("Copied screenshot to Android output", {
              locale,
              device,
              file,
              playStoreLocale,
              screenshotType,
              outputFilename,
            });
          }
        }
      }
    }
  }
}

export async function organizeScreenshots(options: OrganizeScreenshotsOptions): Promise<void> {
  const outputDir = path.resolve(options.output);
  const screenshotsDirectory = path.resolve(options.screenshotsDirectory ?? SCREENSHOTS_DIR);

  const featureGraphicsDirectory = path.resolve(
    options.featureGraphicsDirectory ?? FEATURE_GRAPHICS_DIR,
  );

  logger.info("Organizing screenshots", {
    platform: options.platform,
    inputDirectory: screenshotsDirectory,
    outputDirectory: outputDir,
  });

  // Clean output directory if requested
  if (options.clean) {
    logger.info("Cleaning output directory");

    if (options.platform === "ios") {
      await rm(outputDir, { recursive: true, force: true });
    } else {
      for (const playStoreLocales of Object.values(ANDROID_LOCALE_MAPPING)) {
        for (const playStoreLocale of playStoreLocales) {
          for (const screenshotType of [
            "phoneScreenshots",
            "sevenInchScreenshots",
            "tenInchScreenshots",
          ]) {
            await rm(path.join(outputDir, playStoreLocale, "images", screenshotType), {
              recursive: true,
              force: true,
            });
          }
        }
      }
    }
  }

  // Get all locales
  const locales = await readdir(screenshotsDirectory);

  if (options.platform === "ios") {
    await organizeForIOS(screenshotsDirectory, outputDir, locales);
  } else {
    await organizeForAndroid(screenshotsDirectory, featureGraphicsDirectory, outputDir, locales);
  }

  logger.info("Finished organizing screenshots");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseOptions();
  void organizeScreenshots(options);
}

function hasMappingKey<Mapping extends object>(
  mapping: Mapping,
  key: PropertyKey,
): key is keyof Mapping {
  return Object.hasOwn(mapping, key);
}
