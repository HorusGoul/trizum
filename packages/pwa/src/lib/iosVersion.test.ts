import { describe, expect, test } from "vite-plus/test";
import {
  isBelowMinimumIosVersion,
  parseOsVersion,
  readIosVersionFromUserAgent,
} from "./iosVersion.ts";

const iphone = (version: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`;

describe("iOS versions", () => {
  test.each([
    ["15", [15, 0, 0]],
    ["16.4", [16, 4, 0]],
    ["17.4.1", [17, 4, 1]],
  ] as const)("parses minimum OS version %s", (value, expected) => {
    expect(parseOsVersion(value)).toEqual(expected);
  });

  test.each(["", "16.", "v16", "16.4.1.2", "sixteen"])("rejects minimum OS version %j", (value) => {
    expect(parseOsVersion(value)).toBeNull();
  });

  test("reads the version from iPhone and iPad user agents", () => {
    expect(readIosVersionFromUserAgent(iphone("17_4_1"))).toEqual([17, 4, 1]);
    expect(
      readIosVersionFromUserAgent(
        "Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      ),
    ).toEqual([16, 7, 0]);
    expect(
      readIosVersionFromUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)",
      ),
    ).toBeNull();
  });

  test.each([
    { device: "16_7", minimum: "17.0", below: true },
    { device: "17_0", minimum: "17.0", below: false },
    { device: "17_4", minimum: "16.4", below: false },
    // A frozen user agent (iOS 26 and later report 18.6) is only a lower bound.
    { device: "18_6", minimum: "26.0", below: null },
    { device: "18_7", minimum: "26.0", below: null },
    { device: "18_5", minimum: "26.0", below: true },
    { device: "16_7", minimum: undefined, below: null },
    { device: "16_7", minimum: "garbage", below: null },
  ])("device $device against minimum $minimum is below: $below", ({ device, minimum, below }) => {
    expect(isBelowMinimumIosVersion(minimum, iphone(device))).toBe(below);
  });

  test("cannot tell without a version in the user agent", () => {
    expect(isBelowMinimumIosVersion("17.0", "Mozilla/5.0 (Macintosh)")).toBeNull();
  });
});
