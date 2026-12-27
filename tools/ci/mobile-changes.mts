/// <reference types="node" />

import { appendFile } from "node:fs/promises";
import { changedFiles } from "./changed-files.mts";

const all = ["androidBuild", "androidSync", "iosSync", "androidRuby", "iosRuby"] as const;

type Check = (typeof all)[number];

const android: Check[] = ["androidBuild", "androidSync"];
const native: Check[] = [...android, "iosSync"];
const sync: Check[] = ["androidSync", "iosSync"];

const webBuildInputs = new Set([
  "packages/pwa/index.html",
  "packages/pwa/iconSprite.config.d.mts",
  "packages/pwa/iconSprite.config.mjs",
  "packages/pwa/lingui.config.ts",
  "packages/pwa/polyfillBuiltIns.babelPreset.mjs",
  "packages/pwa/postcss.config.js",
  "packages/pwa/pwa-assets.config.ts",
  "packages/pwa/tailwind.config.js",
  "packages/pwa/vite.config.ts",
  "packages/ui/vite.config.ts",
  "packages/icon-sprite/vite.config.ts",
]);

function checksFor(path: string): readonly Check[] {
  if (
    /^\.github\/workflows\/(ci|mobile-build)\.yml$/.test(path) ||
    /^tools\/ci\/(changed-files|mobile-changes)\.mts$/.test(path) ||
    /^(\.node-version|package\.json|vite\.config\.ts)$/.test(path) ||
    /^packages\/mobile\/(package\.json|vite\.config\.ts)$/.test(path)
  ) {
    return all;
  }

  if (path === "mise.toml" || path.startsWith(".github/actions/setup-mobile-ruby/")) {
    // CocoaPods uses the iOS Ruby bundle during sync.
    return ["androidRuby", "iosRuby", "iosSync"];
  }

  if (path === "packages/mobile/check-ruby-pipelines.sh") return ["androidRuby", "iosRuby"];

  if (path.startsWith(".github/workflows/android-")) return ["androidRuby"];

  if (path.startsWith(".github/workflows/ios-")) return ["iosRuby"];

  if (path.startsWith("packages/mobile/android/")) {
    return /^packages\/mobile\/android\/(Gemfile(\.lock)?$|mise\.toml$|fastlane\/)/.test(path)
      ? ["androidRuby"]
      : android;
  }

  if (path.startsWith("packages/mobile/ios/")) {
    if (path.startsWith("packages/mobile/ios/App/fastlane/")) return ["iosRuby"];

    if (/\/(Gemfile|Podfile)(\.lock)?$|\/mise\.toml$/.test(path)) return ["iosRuby", "iosSync"];

    return ["iosSync"];
  }

  if (/\.(test|spec)\.[cm]?[jt]sx?$|\.md$/.test(path)) return [];

  if (path.startsWith("packages/mobile/")) {
    if (path.startsWith("packages/mobile/docs/")) return [];

    if (/\/(check-sync-clean|copy-client|sync)\.sh$/.test(path)) return sync;

    if (
      /\/(check-android\.sh|generate-android-splash-icon\.ts|run-android-gradle\.ts)$/.test(path)
    ) {
      return android;
    }

    // New wrapper inputs, plugins and Capacitor configuration affect both platforms.
    return native;
  }

  if (
    /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|patches\/.*)$/.test(path) ||
    /^packages\/(pwa|logging|ui|icon-sprite)\/package\.json$/.test(path) ||
    path.startsWith("packages/tsconfig/")
  ) {
    return native;
  }

  // Check Android verifies its generated splash drawable against this source.
  if (path === "packages/pwa/public/maskable.svg") return android;

  if (
    path.startsWith("packages/storage/") ||
    path === "packages/pwa/src/bootstrap.tsx" ||
    path === "packages/pwa/src/lib/storage.ts" ||
    path === "packages/pwa/src/main.tsx" ||
    path === "packages/pwa/src/routes/party.$partyId/-components/SharePartySheet.tsx" ||
    path === "packages/pwa/src/lib/premium/premiumCommerce.ts" ||
    /^packages\/pwa\/src\/(lib|stack)\/native\w+\.ts$/.test(path) ||
    /^packages\/pwa\/src\/lib\/(advertising\/adMobSdk|premium\/revenueCatClient|auth-client)\.ts$/.test(
      path,
    )
  ) {
    return native;
  }

  // capacitor.log.ts loads the logging package while reading the config.
  if (
    path.startsWith("packages/logging/") ||
    webBuildInputs.has(path) ||
    /^packages\/pwa\/tsconfig(\.(node|cfworker))?\.json$/.test(path)
  ) {
    return sync;
  }

  return [];
}

export function mobileChanges(files: string[] | null) {
  const selected = new Set(files === null ? all : files.flatMap(checksFor));

  return Object.fromEntries(all.map((name) => [name, selected.has(name)]));
}

if (import.meta.main) {
  const output = process.env.GITHUB_OUTPUT;

  if (!output) throw new Error("Missing GITHUB_OUTPUT");

  const changes = mobileChanges(await changedFiles());

  for (const [name, selected] of Object.entries(changes)) {
    const line = `${name}=${selected}\n`;
    process.stdout.write(line);
    await appendFile(output, line);
  }
}
