/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileChanges } from "./mobile-changes.mts";

const none = {
  androidBuild: false,
  androidSync: false,
  iosSync: false,
  androidRuby: false,
  iosRuby: false,
};

const android = { ...none, androidBuild: true, androidSync: true };
const native = { ...android, iosSync: true };
const all = { ...native, androidRuby: true, iosRuby: true };

void test("storage changes exercise both native wrappers", () => {
  for (const path of [
    "packages/storage/rust/src/native.rs",
    "packages/storage/src/migration.ts",
    "packages/pwa/src/bootstrap.tsx",
    "packages/pwa/src/lib/storage.ts",
  ]) {
    assert.deepEqual(mobileChanges([path]), native, path);
  }
});

void test("ordinary app, design system, localization and test changes skip native jobs", () => {
  assert.deepEqual(mobileChanges([]), none);
  assert.deepEqual(
    mobileChanges([
      "packages/pwa/src/routes/party.tsx",
      "packages/pwa/src/components/Avatar.tsx",
      "packages/pwa/locale/es/messages.po",
      "packages/pwa/src/lib/nativeCamera.test.ts",
      "packages/pwa/e2e/expense.spec.ts",
      "packages/pwa/playwright.config.ts",
      "packages/pwa/tsconfig.visual.json",
      "packages/mobile/src/run-android-gradle.test.ts",
      "packages/mobile/docs/development.md",
      "packages/ui/src/Button.tsx",
      "packages/icon-sprite/src/index.ts",
    ]),
    none,
  );
});

void test("ambiguous diffs and shared CI controls run everything", () => {
  assert.deepEqual(mobileChanges(null), all);

  for (const path of [
    ".github/workflows/ci.yml",
    "tools/ci/changed-files.mts",
    "tools/ci/mobile-changes.mts",
    "packages/mobile/package.json",
  ]) {
    assert.deepEqual(mobileChanges([path]), all, path);
  }
});

void test("native projects and Android splash inputs stay platform-specific", () => {
  for (const path of [
    "packages/mobile/android/app/build.gradle",
    "packages/mobile/check-android.sh",
    "packages/mobile/src/run-android-gradle.ts",
    "packages/pwa/public/maskable.svg",
  ]) {
    assert.deepEqual(mobileChanges([path]), android, path);
  }

  assert.deepEqual(mobileChanges(["packages/mobile/ios/App/App/SceneDelegate.swift"]), {
    ...none,
    iosSync: true,
  });
});

void test("plugins, native bridges and dependency inputs select native validation without Fastlane", () => {
  for (const path of [
    "packages/mobile/capacitor.config.ts",
    "packages/mobile/admob.config.json",
    "packages/mobile/assets/splash.png",
    "packages/mobile/plugins/new-plugin.ts",
    "packages/pwa/src/stack/nativeBackGesture.ts",
    "packages/pwa/src/routes/party.$partyId/-components/SharePartySheet.tsx",
    "packages/pwa/src/lib/premium/premiumCommerce.ts",
    "packages/pwa/src/lib/advertising/adMobSdk.ts",
    "packages/pwa/package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "patches/plugin.patch",
  ]) {
    assert.deepEqual(mobileChanges([path]), native, path);
  }
});

void test("sync-only inputs do not need Gradle", () => {
  for (const path of [
    "packages/mobile/sync.sh",
    "packages/mobile/check-sync-clean.sh",
    "packages/mobile/copy-client.sh",
    "packages/pwa/vite.config.ts",
    "packages/pwa/iconSprite.config.d.mts",
    "packages/logging/src/index.ts",
  ]) {
    assert.deepEqual(mobileChanges([path]), { ...none, androidSync: true, iosSync: true }, path);
  }
});

void test("Ruby pipelines are independent, with CocoaPods also requiring iOS sync", () => {
  for (const path of [
    "packages/mobile/android/Gemfile.lock",
    "packages/mobile/android/fastlane/Fastfile",
  ]) {
    assert.deepEqual(mobileChanges([path]), { ...none, androidRuby: true }, path);
  }

  const fastlane = "packages/mobile/ios/App/fastlane/Fastfile";
  assert.deepEqual(mobileChanges([fastlane]), { ...none, iosRuby: true });
  assert.deepEqual(mobileChanges([fastlane, "packages/mobile/android/app/build.gradle"]), {
    ...android,
    iosRuby: true,
  });

  for (const path of ["packages/mobile/ios/App/Gemfile.lock", "packages/mobile/ios/App/Podfile"]) {
    assert.deepEqual(mobileChanges([path]), { ...none, iosRuby: true, iosSync: true }, path);
  }

  assert.deepEqual(mobileChanges(["packages/mobile/check-ruby-pipelines.sh"]), {
    ...none,
    androidRuby: true,
    iosRuby: true,
  });
  assert.deepEqual(mobileChanges([".github/actions/setup-mobile-ruby/action.yml"]), {
    ...none,
    androidRuby: true,
    iosRuby: true,
    iosSync: true,
  });
});
