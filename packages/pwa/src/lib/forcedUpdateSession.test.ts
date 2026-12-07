import { describe, expect, test } from "vite-plus/test";
import { advanceForcedUpdateSession, type ForcedUpdateSession } from "./forcedUpdateSession.ts";

describe("forced update session", () => {
  test.each<[ForcedUpdateSession, boolean, boolean, boolean, ForcedUpdateSession]>([
    ["launching", false, false, false, "launching"],
    ["launching", false, false, true, "launching"],
    ["launching", true, false, true, "blocked"],
    ["launching", true, false, false, "released"],
    ["launching", true, true, true, "blocked"],
    // The window closing never raises the block, even on a partial verdict.
    ["launching", false, true, true, "released"],
    ["launching", false, true, false, "released"],
    ["blocked", true, false, true, "blocked"],
    ["blocked", true, false, false, "released"],
    ["released", true, false, true, "released"],
    ["released", false, false, true, "released"],
  ])(
    "%s with launch check settled %s, window closed %s and update required %s becomes %s",
    (session, settled, windowClosed, required, next) => {
      expect(
        advanceForcedUpdateSession(session, {
          isLaunchCheckSettled: settled,
          isWindowClosed: windowClosed,
          isUpdateRequiredNow: required,
        }),
      ).toBe(next);
    },
  );
});
