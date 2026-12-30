import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vite-plus/test";
import { organizeScreenshots } from "./organize-for-fastlane.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "trizum-screenshots-"));
  temporaryDirectories.push(directory);

  return directory;
}

// These tests copy real files, which can take seconds on a busy CI disk.
describe("organizeScreenshots", { timeout: 30_000 }, () => {
  test("produces the same clean and ordered iOS set when rerun", async () => {
    const rootDirectory = await createTemporaryDirectory();
    const screenshotsDirectory = path.join(rootDirectory, "input");
    const deviceDirectory = path.join(screenshotsDirectory, "en", "iphone-6.9");
    const outputDirectory = path.join(rootDirectory, "output");
    await mkdir(deviceDirectory, { recursive: true });
    await mkdir(path.join(outputDirectory, "en-US"), { recursive: true });

    const inputFilenames = [
      "expense-editor.portrait.png",
      "legacy.portrait.png",
      "expense-details.portrait.png",
      "balances.portrait.png",
      "expense-log.portrait.png",
      "group-members.portrait.png",
      "stats.portrait.png",
    ];

    await Promise.all(
      inputFilenames.map((filename) => writeFile(path.join(deviceDirectory, filename), filename)),
    );
    await writeFile(path.join(outputDirectory, "en-US", "stale.png"), "stale");

    const options = {
      clean: true,
      output: outputDirectory,
      platform: "ios" as const,
      screenshotsDirectory,
    };

    await organizeScreenshots(options);
    await unlink(path.join(deviceDirectory, "legacy.portrait.png"));
    await organizeScreenshots(options);

    const outputFilenames = await readdir(path.join(outputDirectory, "en-US"));

    expect(outputFilenames.sort()).toEqual([
      "iPhone-1_expense-log.png",
      "iPhone-2_balances.png",
      "iPhone-3_expense-editor.png",
      "iPhone-4_expense-details.png",
      "iPhone-5_stats.png",
      "iPhone-6_group-members.png",
    ]);
  });

  test("numbers each campaign image once across both stores", async () => {
    const root = await createTemporaryDirectory();
    const screenshotsDirectory = path.join(root, "input");
    const featureGraphicsDirectory = path.join(root, "graphics");
    const output = path.join(root, "output");

    await mkdir(path.join(featureGraphicsDirectory, "en"), { recursive: true });
    await writeFile(path.join(featureGraphicsDirectory, "en", "featureGraphic.png"), "graphic");

    const scenes = ["expenses", "balances", "editor", "detail", "stats", "home"];

    for (const device of ["iphone-6.9", "android"]) {
      const dir = path.join(screenshotsDirectory, "en", device);
      await mkdir(dir, { recursive: true });

      for (const [index, scene] of scenes.entries()) {
        await writeFile(path.join(dir, `0${index + 1}-${scene}.png`), scene);
      }
    }

    for (const platform of ["ios", "android"] as const) {
      await organizeScreenshots({
        platform,
        clean: true,
        output,
        screenshotsDirectory,
        featureGraphicsDirectory,
      });
    }

    const locale = path.join(output, "en-US");
    const expected = scenes.map((name, index) => `${index + 1}_${name}.png`);
    expect((await readdir(locale)).sort()).toEqual([
      ...expected.map((file) => `iPhone-${file}`),
      "images",
    ]);
    expect((await readdir(path.join(locale, "images/phoneScreenshots"))).sort()).toEqual(expected);
  });

  test.each(["ios", "android"] as const)(
    "keeps approved %s assets if a campaign scene is duplicated",
    async (platform) => {
      const root = await createTemporaryDirectory();
      const screenshotsDirectory = path.join(root, "input");
      const device = platform === "ios" ? "iphone-6.9" : "android";
      const input = path.join(screenshotsDirectory, "en", device);
      const output = path.join(root, "output");

      const approved =
        platform === "ios"
          ? path.join(output, "en-US")
          : path.join(output, "en-US/images/phoneScreenshots");

      await mkdir(input, { recursive: true });
      await mkdir(approved, { recursive: true });
      await writeFile(path.join(approved, "approved.png"), "original");

      for (const name of [
        "01-expenses",
        "02-balances",
        "03-editor",
        "04-detail",
        "05-stats",
        "05-stats-copy",
      ]) {
        await writeFile(path.join(input, `${name}.png`), name);
      }

      await expect(
        organizeScreenshots({ platform, screenshotsDirectory, output, clean: true }),
      ).rejects.toThrow(/06-home/);
      expect(await readFile(path.join(approved, "approved.png"), "utf8")).toBe("original");
    },
  );

  test("places Android screenshots and feature graphics in Supply directories", async () => {
    const rootDirectory = await createTemporaryDirectory();
    const screenshotsDirectory = path.join(rootDirectory, "input");
    const featureGraphicsDirectory = path.join(rootDirectory, "feature-graphics");
    const phoneDirectory = path.join(screenshotsDirectory, "es", "android");
    const tabletDirectory = path.join(screenshotsDirectory, "es", "android-tablet");
    const outputDirectory = path.join(rootDirectory, "output");
    const imagesDirectory = path.join(outputDirectory, "es-ES", "images");

    await Promise.all([
      mkdir(phoneDirectory, { recursive: true }),
      mkdir(tabletDirectory, { recursive: true }),
      mkdir(path.join(featureGraphicsDirectory, "es"), { recursive: true }),
      mkdir(path.join(imagesDirectory, "phoneScreenshots"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(phoneDirectory, "balances.portrait.png"), "balances"),
      writeFile(path.join(phoneDirectory, "expense-log.portrait.png"), "expense-log"),
      writeFile(path.join(tabletDirectory, "expense-log.landscape.png"), "tablet"),
      writeFile(path.join(featureGraphicsDirectory, "es", "featureGraphic.png"), "feature"),
      writeFile(path.join(imagesDirectory, "icon.png"), "existing icon"),
      writeFile(path.join(imagesDirectory, "phoneScreenshots", "stale.png"), "stale"),
    ]);

    await organizeScreenshots({
      clean: true,
      featureGraphicsDirectory,
      output: outputDirectory,
      platform: "android",
      screenshotsDirectory,
    });

    await expect(readFile(path.join(imagesDirectory, "featureGraphic.png"), "utf8")).resolves.toBe(
      "feature",
    );
    await expect(readFile(path.join(imagesDirectory, "icon.png"), "utf8")).resolves.toBe(
      "existing icon",
    );
    expect((await readdir(path.join(imagesDirectory, "phoneScreenshots"))).sort()).toEqual([
      "1_expense-log.png",
      "2_balances.png",
    ]);
    expect((await readdir(path.join(imagesDirectory, "sevenInchScreenshots"))).sort()).toEqual([
      "1_expense-log.png",
    ]);
    expect((await readdir(path.join(imagesDirectory, "tenInchScreenshots"))).sort()).toEqual([
      "1_expense-log.png",
    ]);
  });
});
