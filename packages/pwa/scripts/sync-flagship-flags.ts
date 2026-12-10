import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import {
  featureFlagRegistries,
  flagshipFlagStates,
} from "../src/lib/featureFlags/flagshipStates.ts";
import {
  FLAGSHIP_SYNC_USAGE,
  buildDesiredFlagshipFlags,
  createFlagshipApiClient,
  formatFlagshipSyncError,
  formatFlagshipSyncSummary,
  parseDesiredFlagshipFlags,
  parseFlagshipSyncArgs,
  readFlagshipTarget,
  runFlagshipSync,
  serializeDesiredFlagshipFlags,
} from "./flagshipSync.ts";

/*
 * Syncs the feature flag registries to Cloudflare Flagship. Run it with
 * `vp run --filter @trizum/pwa flags:sync`, adding `-- --dry-run`,
 * `-- --create-only`, or `-- --prune`. Pull request previews split it in two:
 * `--export-desired` writes the PR's flags without a token, and `main`'s copy
 * of this script creates them with `--create-only --desired-json`, creating
 * every flag `main` already declares with `main`'s state while reporting the
 * PR's proposed changes as deferred. See docs/cloudflare.md.
 */

async function main() {
  const options = parseFlagshipSyncArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(`${FLAGSHIP_SYNC_USAGE}\n`);

    return;
  }

  if (options.exportDesired !== undefined) {
    const desired = buildDesiredFlagshipFlags(featureFlagRegistries, flagshipFlagStates);

    await writeFile(options.exportDesired, serializeDesiredFlagshipFlags(desired));
    process.stdout.write(`Wrote ${desired.length} desired flags to ${options.exportDesired}\n`);

    return;
  }

  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();

  if (!apiToken) {
    throw new Error(
      "CLOUDFLARE_API_TOKEN is not set: it needs Flagship read access, and write access unless --dry-run",
    );
  }

  // Validated first, so a bad state fails without a network call.
  const local = buildDesiredFlagshipFlags(featureFlagRegistries, flagshipFlagStates);

  const proposed =
    options.desiredJson === undefined
      ? undefined
      : parseDesiredFlagshipFlags(await readFile(options.desiredJson, "utf8"));

  const desired = proposed ?? local;

  // A preview diffs the PR's flags, so its changes to existing flags show as
  // deferred, but a missing flag this checkout (main) declares is created with
  // main's state: a preview never publishes a state that hasn't merged.
  const trustedForCreate =
    proposed !== undefined && options.createOnly
      ? new Map(local.map((flag) => [flag.key, flag]))
      : undefined;

  // Always this checkout's wrangler.jsonc, never the desired flags file.
  const target = await readFlagshipTarget(
    new URL("../wrangler.jsonc", import.meta.url),
    process.env,
  );

  process.stdout.write(
    `Syncing ${desired.length} flags to Flagship app ${target.appId}${options.createOnly ? " (create only)" : ""}${options.dryRun ? " (dry run)" : ""}\n`,
  );

  const result = await runFlagshipSync({
    client: createFlagshipApiClient({ ...target, apiToken }),
    desired,
    options,
    dryRun: options.dryRun,
    trustedForCreate,
  });

  process.stdout.write(`${formatFlagshipSyncSummary(result, options.dryRun)}\n`);

  if (result.plan.conflicts.length > 0) {
    process.stderr.write(
      "Flagship has flags whose type differs from the registry. Fix or delete them in Flagship, or rename the flag in code.\n",
    );
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  const failure = error instanceof Error ? error : new Error(String(error));

  process.stderr.write(`${formatFlagshipSyncError(failure, process.env.CLOUDFLARE_API_TOKEN)}\n`);
  process.exitCode = 1;
}
