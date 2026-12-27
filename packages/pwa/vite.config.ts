import { z } from "zod";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { getConfig as getLinguiConfig } from "@lingui/conf";
import type { Plugin } from "vite-plus";
import { configDefaults, defineConfig, perEnvironmentPlugin } from "vite-plus";
import react from "@vitejs/plugin-react";
import babel, { defineRolldownBabelPreset } from "@rolldown/plugin-babel";
import browserslistToEsbuild from "browserslist-to-esbuild";
import { tanstackRouter } from "@trizum/router-plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import wasm from "vite-plugin-wasm";
import { lingui } from "@lingui/vite-plugin";
import { VitePWA } from "vite-plugin-pwa";
import license from "rollup-plugin-license";
import { cloudflare } from "@cloudflare/vite-plugin";
import { sentryCloudflareVitePlugin } from "@sentry/cloudflare/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { createIconSpritePlugin } from "@trizum/icon-sprite/vite";
import iconSpriteConfig from "./iconSprite.config.mjs";
import { portlessServer } from "./scripts/localServer.ts";
import { topLevelAwaitPlugin } from "./scripts/topLevelAwaitPlugin.ts";

const ReactCompilerConfig = {};
const sentryOrg = "horusdev";
const sentryProject = "trizum-pwa";

const packageRoot = fileURLToPath(new URL(".", import.meta.url));
const packageRequire = createRequire(new URL("package.json", import.meta.url));
const sentryCliBin = packageRequire.resolve("@sentry/cli/bin/sentry-cli");
const adMobIdentifierSchema = z.string().trim().min(1);
const adMobConfig = readAdMobConfig();
const linguiConfigPath = path.resolve(packageRoot, "lingui.config.ts");

const linguiConfig = getLinguiConfig({
  cwd: packageRoot,
  configPath: linguiConfigPath,
});

const linguiBabelPlugin = packageRequire.resolve("@lingui/babel-plugin-lingui-macro");
const reactCompilerBabelPlugin = packageRequire.resolve("babel-plugin-react-compiler");

// SAFETY: core-js is a pinned dependency whose package.json always has a version.
const coreJsVersion = (packageRequire("core-js/package.json") as { version: string }).version;

const reactCompilerPreset = defineRolldownBabelPreset({
  preset: () => ({
    plugins: [[reactCompilerBabelPlugin, ReactCompilerConfig]],
  }),
  rolldown: {
    filter: { code: /\b[A-Z]|\buse/ },
    applyToEnvironmentHook: (env: { config: { consumer?: string } }) =>
      env.config.consumer === "client",
    optimizeDeps: {
      include: ["react/compiler-runtime"],
    },
  },
});

const polyfillBuiltInsPreset = defineRolldownBabelPreset({
  preset: [
    path.resolve(packageRoot, "polyfillBuiltIns.babelPreset.mjs"),
    { coreJsVersion, resolveFrom: packageRoot },
  ],
  rolldown: {
    applyToEnvironmentHook: (env: { config: { consumer?: string } }) =>
      env.config.consumer === "client",
    configResolvedHook: (config: { command: string }) => config.command === "build",
  },
});

// Read package.json version
// SAFETY: This repository-owned package manifest supplies the build version and description.
const packageJson = JSON.parse(
  readFileSync(path.resolve(packageRoot, "package.json"), "utf-8"),
) as { version: string; description: string; browserslist: string[] };

// package.json "browserslist" lists the browsers the app supports. The build
// compiles syntax down to them, and core-js fills in the built-ins they lack.
// Vite's build.target takes esbuild-style targets rather than a browserslist.
const supportedBrowsers = packageJson.browserslist;
const buildTarget = browserslistToEsbuild(supportedBrowsers);

const appVersion = packageJson.version;
const description = packageJson.description;

// Get git commit hash
let appCommit = "unknown";

try {
  appCommit = execSync("git rev-parse --short HEAD").toString().trim();
} catch {
  // Git not available or not in a git repository
  process.stderr.write("Could not determine git commit hash\n");
}

const fullVersion = `${appVersion}-${appCommit}`;

// Keep task definitions literal so Vite+ can discover them before workspace
// plugins have been built. Acquire the local slot before running prerequisites.
// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const isTest = mode === "test" || process.env.VITEST === "true";
  const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN?.trim();
  const hasSentryAuthToken = Boolean(sentryAuthToken);

  process.env.VITE_APP_WSS_URL =
    mode === "production" ? "wss://server.trizum.app/sync" : "wss://dev-sync.trizum.app";
  process.env.VITE_APP_AUTH_URL =
    process.env.VITE_APP_AUTH_URL ?? (mode === "production" ? "https://trizum.app" : "");
  process.env.VITE_APP_VERSION = appVersion;
  process.env.VITE_APP_COMMIT = appCommit;
  process.env.VITE_APP_FULL_VERSION = fullVersion;
  process.env.VITE_APP_REVENUECAT_TEST_STORE =
    process.env.TRIZUM_REVENUECAT_TEST_STORE === "true" ? "true" : "false";
  process.env.VITE_APP_ADMOB_ANDROID_APP_OPEN_ID = adMobConfig.android.appOpen;
  process.env.VITE_APP_ADMOB_ANDROID_INTERSTITIAL_ID = adMobConfig.android.interstitial;
  process.env.VITE_APP_ADMOB_IOS_APP_OPEN_ID = adMobConfig.ios.appOpen;
  process.env.VITE_APP_ADMOB_IOS_INTERSTITIAL_ID = adMobConfig.ios.interstitial;

  // SAFETY: These plugins implement the Vite hooks accepted by Vite+; their published types refer to a separate Vite package version.
  // SAFETY: The WASM plugin implements Vite hooks accepted by Vite+; its published types refer to a separate Vite package version.
  return {
    run: {
      tasks: {
        build: {
          command: "trizum-validate build vp run build:inner",
          cache: false,
        },
        "build:inner": {
          command: "NODE_ENV=production vp build",
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
          cache: {
            // Local migrations touch D1 even when no migration is pending.
            // Keep Wrangler config and migrations tracked, but ignore local data.
            input: [{ auto: true }, "!.wrangler/state/**"],
            env: [
              "SENTRY_AUTH_TOKEN",
              "TRIZUM_LIVE_ADS",
              "TRIZUM_REVENUECAT_TEST_STORE",
              "VITE_APP_AD_TEST_MODE",
              "VITE_APP_AUTH_URL",
              "VITE_APP_ANALYTICS_URL",
              "VITE_APP_DISABLE_ANALYTICS",
              "VITE_APP_DISABLE_SENTRY",
              "VITE_E2E_HARNESS",
              "VITE_APP_ENABLE_ANALYTICS",
            ],
            output: ["dist/**"],
          },
        },
        check: {
          command: "trizum-validate check vp run check:inner",
          cache: false,
        },
        "check:inner": {
          command: "vp check . && vp exec wrangler d1 migrations apply DB --local --force",
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
        codegen: {
          // Keep the UI build in this graph so shared prerequisites run once.
          command: "node ../icon-sprite/dist/cli.js ./iconSprite.config.mjs",
          dependsOn: [
            "@trizum/icon-sprite#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
          ],
          cache: {
            input: [{ auto: true }, "!src/generated/**", "../ui/src/**", "../ui/icons/**"],
            output: ["src/generated/iconSprite.svg", "src/generated/iconSprite.gen.ts"],
          },
        },
        deploy: {
          command: "vp exec wrangler deploy",
          cache: false,
          dependsOn: ["build"],
        },
        dev: {
          command: "portless run --name trizum vp dev",
          cache: false,
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
        "icons:generate": {
          command: "node ../icon-sprite/dist/cli.js ./iconSprite.config.mjs",
          dependsOn: [
            "@trizum/icon-sprite#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
          ],
          cache: {
            input: [{ auto: true }, "!src/generated/**", "../ui/src/**", "../ui/icons/**"],
            output: ["src/generated/iconSprite.svg", "src/generated/iconSprite.gen.ts"],
          },
        },
        "flags:sync": {
          command: "node scripts/sync-flagship-flags.ts",
          cache: false,
        },
        "flags:sync:create-only": {
          command: "node scripts/sync-flagship-flags.ts --create-only",
          cache: false,
        },
        "flags:sync:dry-run": {
          command: "node scripts/sync-flagship-flags.ts --dry-run",
          cache: false,
        },
        preview: {
          command: "portless run --name trizum-preview vp preview",
          cache: false,
        },
        test: {
          command: "trizum-validate test vp run test:inner",
          cache: false,
        },
        "test:inner": {
          // A literal "." also matches every suite when a caller passes focused filters.
          command: "vp test run",
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
        "test:e2e": {
          command: "trizum-validate e2e vp run test:e2e:inner",
          cache: false,
        },
        "test:e2e:inner": {
          command: "vp exec playwright test",
          cache: false,
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
        "test:visual": {
          command: "trizum-validate visual vp run test:visual:inner",
          cache: false,
        },
        "test:visual:inner": {
          command:
            "vp exec tsc -p tsconfig.visual.json && vp exec playwright test --config playwright.visual.config.ts",
          cache: false,
          dependsOn: [
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
        "review:capture": {
          command: "trizum-validate visual vp run review:capture:inner",
          cache: false,
        },
        "review:capture:inner": {
          command: "vp exec playwright test --config playwright.review.config.ts",
          cache: false,
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
        review: {
          command: "portless run --name trizum-review node e2e/review/server.ts",
          cache: false,
        },
        "test:e2e:prebuilt": {
          command: "trizum-validate e2e vp run test:e2e:prebuilt:inner",
          cache: false,
        },
        "test:e2e:prebuilt:inner": {
          command: "PLAYWRIGHT_SKIP_BUILD=true vp exec playwright test",
          cache: false,
        },
        "test:e2e:headed": {
          command: "trizum-validate e2e vp run test:e2e:headed:inner",
          cache: false,
        },
        "test:e2e:headed:inner": {
          command: "vp exec playwright test --headed",
          cache: false,
          dependsOn: [
            "@trizum/mcp#build",
            "@trizum/analytics#build",
            "@trizum/logging#build",
            "@trizum/react-suspense-cache#build",
            "@trizum/revenuecat-api#build",
            "@trizum/ui#build",
            "@trizum/router-dev#build",
            "@trizum/stack-motion#build",
            "@trizum/storage#build",
            "codegen",
          ],
        },
      },
    },
    build: {
      target: buildTarget,
      sourcemap: true,
      minify: true,
    },
    worker: {
      format: "es",
      plugins: () => [
        wasm() as Plugin,
        topLevelAwaitPlugin(),
        // The main build receives the finished worker as an asset, too late to add its comment.
        appendSourceMappingURLPlugin(),
        polyfillBuiltInsPlugin(),
      ],
    },
    resolve: {
      alias: [
        {
          // Cloudflare Worker validation does not expose CommonJS require.
          find: /^debug$/,
          replacement: "debug/src/browser.js",
        },
        {
          // The PWA Worker uses the WebSocket client adapter and should bind to
          // the runtime WebSocket global instead of the Node ws package.
          find: /^isomorphic-ws$/,
          replacement: "isomorphic-ws/browser.js",
        },
      ],
    },
    test: {
      exclude: [...configDefaults.exclude, "e2e/**"],
      include: ["api/**/*.test.ts", "scripts/**/*.test.ts", "src/**/*.test.{ts,tsx}"],
      name: "pwa",
    },
    plugins: [
      portlessServer(),
      ...(isTest
        ? []
        : [
            cloudflare({
              remoteBindings: process.env.CLOUDFLARE_REMOTE_BINDINGS === "true",
              // wrangler.jsonc names the production sync server. The API has to look for
              // documents on the same server as the client it is running with.
              config: { vars: { AUTOMERGE_WSS_URL: process.env.VITE_APP_WSS_URL } },
            }),
            sentryCloudflareVitePlugin({
              _experimental: {
                autoInstrumentation: true,
                useDiagnosticsChannelInjection: true,
              },
            }),
          ]),
      tanstackRouter(),
      tailwindcss(),
      react(),
      babel({
        include: /\/src\/.*\.[cm]?[jt]sx?$/,
        plugins: [[linguiBabelPlugin, { linguiConfig }]],
        presets: [reactCompilerPreset],
      }),
      wasm() as Plugin,
      clientTopLevelAwaitPlugin(),
      polyfillBuiltInsPlugin(),
      lingui({
        cwd: packageRoot,
        configPath: linguiConfigPath,
      }),
      automergeRepoImportMethodPlugin(),
      createIconSpritePlugin(iconSpriteConfig),
      VitePWA({
        registerType: "prompt",
        workbox: {
          globPatterns: ["**/*.{js,wasm,css,html,svg}"],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          additionalManifestEntries: [{ url: "/THIRD-PARTY-LICENSES.txt", revision: null }],
          navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        },
        outDir: "dist/client",
        manifest: {
          name: "trizum",
          short_name: "trizum",
          description,
          theme_color: "#000000",
          background_color: "#000000",
          display: "standalone",
          icons: [
            {
              src: "maskable-icon-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
            {
              src: "pwa-64x64.png",
              sizes: "64x64",
              type: "image/png",
            },
            {
              src: "pwa-192x192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: "pwa-512x512.png",
              sizes: "512x512",
              type: "image/png",
            },
          ],
        },
      }),
      // Generate third-party licenses file during build
      license({
        thirdParty: {
          includePrivate: false,
          output: {
            file: path.resolve(packageRoot, "dist/client", "THIRD-PARTY-LICENSES.txt"),
            template(dependencies) {
              return dependencies
                .map((dep) => {
                  const repository =
                    dep.repository instanceof Object ? dep.repository.url : dep.repository;

                  const lines = [
                    `${dep.name}${dep.version ? `@${dep.version}` : ""}`,
                    dep.license ? `License: ${dep.license}` : "",
                    dep.author ? `Author: ${dep.author.text()}` : "",
                    repository ? `Repository: ${repository}` : "",
                    "",
                  ];

                  if (dep.licenseText) {
                    lines.push(dep.licenseText, "");
                  }

                  lines.push("-".repeat(80), "");

                  return lines.filter((line) => line !== undefined).join("\n");
                })
                .join("\n");
            },
          },
        },
      }),
      appendSourceMappingURLPlugin(),
      ...(hasSentryAuthToken
        ? [
            sentryVitePlugin({
              org: sentryOrg,
              project: sentryProject,
              authToken: sentryAuthToken,
              release: {
                create: true,
                name: fullVersion,
                setCommits: {
                  auto: true,
                  ignoreMissing: true,
                },
                inject: true,
              },
              sourcemaps: {
                disable: true,
              },
            }),
          ]
        : []),
      sentrySourcemapsPlugin(),
      sentrySourcemapsPlugin("trizum", "trizum-worker"),
    ],
  };
});

interface AdMobPlatformConfig {
  appId: string;
  appOpen: string;
  interstitial: string;
}

interface AdMobConfigFile {
  test: { android: AdMobPlatformConfig; ios: AdMobPlatformConfig };
  live: { android: AdMobPlatformConfig; ios: AdMobPlatformConfig };
}

function readAdMobConfig() {
  const configPath = path.resolve(packageRoot, "../mobile/admob.config.json");
  // SAFETY: This repository-owned AdMob JSON file uses the shared mobile build-config shape; CI validates the app/ad-unit IDs.
  const config = JSON.parse(readFileSync(configPath, "utf-8")) as AdMobConfigFile;
  const isLive = process.env.TRIZUM_LIVE_ADS === "true";
  const selected = isLive ? config.live : config.test;

  for (const [platform, values] of Object.entries(selected)) {
    for (const [name, value] of Object.entries(values)) {
      if (!adMobIdentifierSchema.safeParse(value).success) {
        throw new Error(`Missing ${isLive ? "live" : "test"} AdMob ${platform} ${name}`);
      }
    }
  }

  return selected;
}

/**
 * Plugin to append //# sourceMappingURL= comments at the end of every JS asset.
 */
function appendSourceMappingURLPlugin(): Plugin {
  return {
    name: "vite-plugin-append-source-mapping-url",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (fileName.endsWith(".js") && chunk.type === "chunk" && bundle[`${fileName}.map`]) {
          const mapFileName = `${fileName.split("/").pop()}.map`;
          const comment = `\n//# sourceMappingURL=${mapFileName}`;

          // Only append if not already present
          if (!chunk.code.includes("//# sourceMappingURL=")) {
            chunk.code += comment;
          }
        }
      }
    },
  };
}

function clientTopLevelAwaitPlugin(): Plugin {
  return perEnvironmentPlugin("trizum-client-top-level-await", (environment) =>
    environment.config.consumer === "client" ? topLevelAwaitPlugin() : false,
  );
}

/**
 * Adds a core-js import for each built-in (such as `Error.isError`) that the
 * supported browsers lack, in every client module that uses one, including
 * dependencies and the app worker. Vite only compiles syntax down to the build
 * target; it leaves built-in APIs alone.
 */
function polyfillBuiltInsPlugin() {
  return babel({
    include: /\.[cm]?[jt]sx?$/,
    exclude: [
      // Bundler runtime helpers (virtual \0 modules) load before any polyfill
      // chunk, so importing polyfills from them creates a circular import.
      /^\0/,
      // core-js must not polyfill itself.
      /[\\/]node_modules[\\/]core-js[\\/]/,
    ],
    // Dependencies that ship CommonJS get require() calls instead of imports.
    parserOpts: { sourceType: "unambiguous" },
    targets: supportedBrowsers,
    presets: [polyfillBuiltInsPreset],
    parallel: true,
  });
}

function automergeRepoImportMethodPlugin(): Plugin {
  return {
    name: "trizum-automerge-repo-import-method",
    apply: "serve",
    enforce: "pre",
    transform(code, id) {
      const normalizedId = id.split("?")[0];

      const isAutomergeRepoSourceFile = normalizedId.endsWith(
        "/node_modules/@automerge/automerge-repo/dist/Repo.js",
      );

      const isAutomergeRepoOptimizedChunk =
        normalizedId.includes("/node_modules/.vite/deps/") &&
        code.includes("node_modules/.pnpm/@automerge+automerge-repo@");

      if (
        (!isAutomergeRepoSourceFile && !isAutomergeRepoOptimizedChunk) ||
        !code.includes("import(binary, args)")
      ) {
        return null;
      }

      // Vite dev import analysis can mistake Automerge Repo#import for a dynamic import.
      // Remove this shim when Vite no longer rewrites class methods named `import`.
      return code.replace(
        /\n(\s*)import\(binary,\s*args\)\s*\{/g,
        '\n$1["import"](binary, args) {',
      );
    },
  };
}

function sentrySourcemapsPlugin(output = "client", project = sentryProject): Plugin {
  const outputDist = path.resolve(packageRoot, "dist", output);
  let sawBundle = false;
  let processed = false;

  return {
    name: `trizum-sentry-sourcemaps-${output}`,
    apply: "build",
    enforce: "post",
    writeBundle(options) {
      if (options.dir && path.resolve(packageRoot, options.dir) === outputDist) {
        sawBundle = true;
      }
    },
    closeBundle() {
      if (!sawBundle || processed) {
        return;
      }

      processed = true;

      if (!existsSync(outputDist)) {
        throw new Error(`Expected build output at ${outputDist}`);
      }

      runSentryCli(["sourcemaps", "inject", outputDist]);

      if (!process.env.SENTRY_AUTH_TOKEN?.trim()) {
        process.stdout.write("SENTRY_AUTH_TOKEN is not set, skipping sourcemaps upload\n");

        return;
      }

      process.stdout.write(
        `Uploading sourcemaps to Sentry for release ${fullVersion}. Org: ${sentryOrg}, Project: ${project}\n`,
      );

      runSentryCli(
        [
          "sourcemaps",
          "upload",
          "--release",
          fullVersion,
          "--org",
          sentryOrg,
          "--project",
          project,
          outputDist,
        ],
        project,
      );
    },
  };
}

function runSentryCli(args: string[], project = sentryProject) {
  execFileSync(process.execPath, [sentryCliBin, ...args], {
    cwd: packageRoot,
    env: {
      ...process.env,
      SENTRY_ORG: sentryOrg,
      SENTRY_PROJECT: project,
    },
    stdio: "inherit",
  });
}
