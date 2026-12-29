import { describe, expect, test } from "vite-plus/test";
import { previewFiles } from "./generate-previews.ts";

describe("store preview sets", () => {
  test("previews the numbered campaign in upload order", () => {
    const files = [
      "01-expenses",
      "02-balances",
      "03-editor",
      "04-detail",
      "05-stats",
      "06-home",
    ].map((scene) => `${scene}.png`);

    expect(previewFiles([".DS_Store", ...files.toReversed()])).toEqual(files);
  });

  test("keeps draft captures in story order for both orientations", () => {
    for (const orientation of ["portrait", "landscape"]) {
      const files = [
        "expense-log",
        "balances",
        "expense-editor",
        "expense-details",
        "stats",
        "group-members",
      ].map((scene) => `${scene}.${orientation}.png`);

      expect(previewFiles(files.toReversed())).toEqual(files);
    }
  });

  test("rejects incomplete sets", () => {
    expect(() => previewFiles(["01-expenses.png"])).toThrow(/six screenshots/);
  });
});
