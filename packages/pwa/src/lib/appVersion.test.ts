import { describe, expect, test } from "vite-plus/test";
import {
  compareAppVersions,
  isOlderAppVersion,
  isUpdateRequired,
  parseAppVersion,
} from "./appVersion.ts";

describe("app versions", () => {
  test.each([
    ["1.15.0", [1, 15, 0]],
    ["0.0.0", [0, 0, 0]],
    ["10.200.3000", [10, 200, 3000]],
  ] as const)("parses %s", (value, expected) => {
    expect(parseAppVersion(value)).toEqual(expected);
  });

  test.each(["", "1.15", "1.15.0.1", "v1.15.0", "1.15.0-beta.1", " 1.15.0", "01.2.3", "a.b.c"])(
    "rejects %j",
    (value) => {
      expect(parseAppVersion(value)).toBeNull();
    },
  );

  test.each([
    ["1.9.0", "1.10.0", -1],
    ["1.10.0", "1.9.0", 1],
    ["2.0.0", "1.99.99", 1],
    ["1.15.0", "1.15.0", 0],
    ["1.15.1", "1.15.2", -1],
  ])("compares %s with %s numerically", (a, b, expected) => {
    expect(compareAppVersions(a, b)).toBe(expected);
  });

  test("cannot compare malformed versions", () => {
    expect(compareAppVersions("1.15.0", "latest")).toBeNull();
    expect(isOlderAppVersion("dev", "1.15.0")).toBe(false);
    expect(isOlderAppVersion("1.15.0", null)).toBe(false);
    expect(isOlderAppVersion("1.15.0", "1.16.0")).toBe(true);
  });
});

describe("forced update verdict", () => {
  test.each([
    { appVersion: "1.14.9", limit: "1.15.0", available: true, required: true },
    { appVersion: "1.15.0", limit: "1.15.0", available: true, required: true },
    { appVersion: "1.15.1", limit: "1.15.0", available: true, required: false },
    { appVersion: "1.9.0", limit: "1.10.0", available: true, required: true },
    { appVersion: "1.14.0", limit: "1.15.0", available: false, required: false },
    { appVersion: "1.14.0", limit: null, available: true, required: false },
    { appVersion: "1.14.0", limit: "garbage", available: true, required: false },
    { appVersion: "", limit: "1.15.0", available: true, required: false },
  ])(
    "$appVersion with limit $limit and an update $available is required: $required",
    ({ appVersion, limit, available, required }) => {
      expect(
        isUpdateRequired({
          appVersion,
          forceUpdateUpToVersion: limit,
          hasUpdate: available,
        }),
      ).toBe(required);
    },
  );
});
