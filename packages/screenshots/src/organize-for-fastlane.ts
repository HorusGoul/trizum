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

import { copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { FEATURE_GRAPHICS_DIR } from "./feature-graphic.ts";
import { configureScreenshotsLogging, getLogger } from "./log.ts";
import {
  STORE_SCREENSHOT_ORDER,
  type StoreLocale,
  type STORE_DEVICE_OUTPUTS,
} from "./store-design.ts";
import { frames } from "./winter/screens.ts";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const SCREENSHOTS_DIR = path.resolve(ROOT_DIR, "screenshots");

configureScreenshotsLogging();

const logger = getLogger("organizeForFastlane");

type Platform = "ios" | "android";

type StoreDevice = keyof typeof STORE_DEVICE_OUTPUTS;

// Map from our locale codes to App Store Connect locale codes
const IOS_LOCALE_MAPPING = {
  en: ["en-US", "en-GB", "en-AU", "en-CA"],
  es: ["es-ES", "es-MX"],
} satisfies Record<StoreLocale, string[]>;

// Map from our locale codes to Google Play Store locale codes
const ANDROID_LOCALE_MAPPING = {
  en: ["en-US"],
  es: ["es-ES"],
} satisfies Record<StoreLocale, string[]>;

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
} satisfies Record<StoreDevice, string | null>;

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
} satisfies Record<StoreDevice, string[] | null>;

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

interface LocaleScreenshots {
  locale: StoreLocale;
  devices: { device: StoreDevice; files: string[] }[];
}

async function readScreenshots(
  directory: string,
  platform: Platform,
): Promise<LocaleScreenshots[]> {
  const mapping = platform === "ios" ? IOS_DEVICE_FRAME_MAPPING : ANDROID_DEVICE_MAPPING;
  const locales = platform === "ios" ? IOS_LOCALE_MAPPING : ANDROID_LOCALE_MAPPING;
  const sets: LocaleScreenshots[] = [];
  const campaignSets = new Set<string>();

  for (const locale of await readdir(directory)) {
    if (!hasMappingKey(locales, locale)) continue;
    const devices: LocaleScreenshots["devices"] = [];

    for (const device of await readdir(path.join(directory, locale))) {
      if (!hasMappingKey(mapping, device) || !mapping[device]) continue;
      const files = orderedScreenshots(await readdir(path.join(directory, locale, device)));

      if (!files.length) throw new Error(`No screenshots for ${locale}/${device}`);

      if (files[0] === frames[0].name) campaignSets.add(`${locale}/${device}`);
      devices.push({ device, files });
    }

    if (devices.length) sets.push({ locale, devices });
  }

  if (!sets.length) throw new Error(`No screenshots for ${platform}`);

  // Draft exports can be partial. A numbered campaign replaces the entire store.
  if (campaignSets.size > 0) {
    for (const locale of Object.keys(locales)) {
      for (const [device, target] of Object.entries(mapping)) {
        if (target && !campaignSets.has(`${locale}/${device}`)) {
          throw new Error(`Missing campaign screenshots for ${locale}/${device}`);
        }
      }
    }
  }

  return sets;
}

export function orderedScreenshots(files: string[]): string[] {
  const images = files.filter((file) => file.endsWith(".png"));

  if (images.some((file) => /^\d+-/.test(file))) {
    const expected = frames.map(({ name }) => name);

    if (images.length !== expected.length || expected.some((name) => !images.includes(name))) {
      throw new Error(`Expected six screenshots in campaign order: ${expected.join(", ")}`);
    }

    return expected;
  }

  return images.sort(compareScreenshotFilenames);
}

function screenshotName(filename: string): string {
  // Fastlane assigns its own index to both numbered releases and unnumbered drafts.
  return filename.split(".")[0].replace(/^\d+-/, "");
}

function getScreenshotIndex(filename: string): number {
  // Extract the name from filename (e.g., "expense-log.portrait.png" -> "expense-log")
  const name = filename.split(".")[0];
  const index = STORE_SCREENSHOT_ORDER.findIndex((entry) => entry === name);

  return index === -1 ? 999 : index;
}

function compareScreenshotFilenames(a: string, b: string): number {
  const orderDifference = getScreenshotIndex(a) - getScreenshotIndex(b);

  return orderDifference || (a < b ? -1 : a > b ? 1 : 0);
}

async function organizeForIOS(
  screenshotsDirectory: string,
  outputDir: string,
  sets: LocaleScreenshots[],
): Promise<void> {
  for (const { locale, devices } of sets) {
    const appStoreLocales = IOS_LOCALE_MAPPING[locale];

    for (const { device, files } of devices) {
      const deviceFrame = IOS_DEVICE_FRAME_MAPPING[device];

      if (!deviceFrame) continue;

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
  sets: LocaleScreenshots[],
): Promise<void> {
  for (const { locale, devices } of sets) {
    const playStoreLocales = ANDROID_LOCALE_MAPPING[locale];

    for (const playStoreLocale of playStoreLocales) {
      const imagesOutputDir = path.join(outputDir, playStoreLocale, "images");
      await mkdir(imagesOutputDir, { recursive: true });
      await copyFile(
        path.resolve(featureGraphicsDirectory, locale, "featureGraphic.png"),
        path.join(imagesOutputDir, "featureGraphic.png"),
      );
      logger.info("Copied feature graphic to Android output", { locale, playStoreLocale });
    }

    for (const { device, files } of devices) {
      const screenshotTypes = ANDROID_DEVICE_MAPPING[device];

      if (!screenshotTypes) continue;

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

  // Validate every input set before removing the approved screenshots.
  const sets = await readScreenshots(screenshotsDirectory, options.platform);

  if (options.platform === "android") {
    for (const { locale } of sets) {
      const graphic = path.join(featureGraphicsDirectory, locale, "featureGraphic.png");

      if (!(await stat(graphic)).isFile()) throw new Error(`Invalid feature graphic: ${graphic}`);
    }
  }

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

  if (options.platform === "ios") {
    await organizeForIOS(screenshotsDirectory, outputDir, sets);
  } else {
    await organizeForAndroid(screenshotsDirectory, featureGraphicsDirectory, outputDir, sets);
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
