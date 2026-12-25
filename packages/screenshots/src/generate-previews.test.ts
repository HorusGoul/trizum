import { describe, expect, test } from "vite-plus/test";
import { getStorePreviewScreenshotFilename } from "./generate-previews.ts";

describe("store preview sets", () => {
  test("uses each device's generated screenshot orientation", () => {
    expect(getStorePreviewScreenshotFilename("android", "expense-log")).toBe(
      "expense-log.portrait.png",
    );
    expect(getStorePreviewScreenshotFilename("android-tablet", "expense-log")).toBe(
      "expense-log.landscape.png",
    );
  });
});
