import { describe, expect, test } from "vite-plus/test";
import { advanceForcedUpdateSession, type ForcedUpdateSession } from "./forcedUpdateSession.ts";

describe("forced update session", () => {
  test.each<[ForcedUpdateSession, boolean, boolean, ForcedUpdateSession]>([
    ["launching", false, false, "launching"],
    ["launching", false, true, "launching"],
    ["launching", true, true, "blocked"],
    ["launching", true, false, "released"],
    ["blocked", true, true, "blocked"],
    ["blocked", true, false, "released"],
    ["released", true, true, "released"],
    ["released", false, true, "released"],
  ])(
    "%s with launch check done %s and update required %s becomes %s",
    (session, done, required, next) => {
      expect(
        advanceForcedUpdateSession(session, {
          isLaunchCheckDone: done,
          isUpdateRequiredNow: required,
        }),
      ).toBe(next);
    },
  );
});
