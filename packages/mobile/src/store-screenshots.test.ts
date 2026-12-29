import { readdir, readFile } from "node:fs/promises";
import { expect, test } from "vite-plus/test";

async function checkSet(directory: URL, prefix: string, width: number, height: number) {
  const files = (await readdir(directory))
    .filter((name) => name.startsWith(prefix) && name.endsWith(".png"))
    .sort();

  for (const [index, name] of files.entries()) {
    expect(name.startsWith(`${prefix}${index + 1}_`)).toBe(true);
    const png = await readFile(new URL(name, directory));
    expect(png.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    expect(png[25]).toBe(2);
  }

  return files;
}

// Fastlane sync removes remote screenshots that are absent from the checkout.
test.each(["en-US", "en-GB", "en-AU", "en-CA", "es-ES", "es-MX"])(
  "has complete iOS artwork for %s",
  async (locale) => {
    const dir = new URL(`../ios/App/fastlane/screenshots/${locale}/`, import.meta.url);
    expect(await checkSet(dir, "iPhone-", 1320, 2868)).toHaveLength(6);
    expect(await checkSet(dir, "iPad-", 2064, 2752)).toHaveLength(6);
  },
);

test.each(["en-US", "es-ES"])("has complete Play artwork for %s", async (locale) => {
  const dir = new URL(`../android/fastlane/metadata/android/${locale}/images/`, import.meta.url);
  expect(await checkSet(new URL("phoneScreenshots/", dir), "", 1080, 1920)).toHaveLength(6);

  for (const folder of ["sevenInchScreenshots/", "tenInchScreenshots/"]) {
    expect(await checkSet(new URL(folder, dir), "", 2560, 1440)).toHaveLength(6);
  }
});
