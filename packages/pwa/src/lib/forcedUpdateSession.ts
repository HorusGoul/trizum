import { useEffect, useState } from "react";

/**
 * How long the launch check may take before the app is released for this
 * session. A forced-update screen that appeared later could replace a form
 * the user has started, so a slow or hung check fails open instead.
 */
export const LAUNCH_CHECK_WINDOW_MS = 8_000;

/**
 * - `launching`: the launch check has not settled; the app is usable.
 * - `blocked`: the launch check required an update; the screen is up.
 * - `released`: no block for the rest of this session.
 */
export type ForcedUpdateSession = "launching" | "blocked" | "released";

/**
 * Only a launch check that settled inside the window can raise the block.
 * A window that closes first releases the session whatever is known by then.
 * Later checks can only clear the block, and a cleared block stays cleared.
 */
export function advanceForcedUpdateSession(
  session: ForcedUpdateSession,
  {
    isLaunchCheckSettled,
    isWindowClosed,
    isUpdateRequiredNow,
  }: { isLaunchCheckSettled: boolean; isWindowClosed: boolean; isUpdateRequiredNow: boolean },
): ForcedUpdateSession {
  switch (session) {
    case "launching":
      if (isLaunchCheckSettled) return isUpdateRequiredNow ? "blocked" : "released";

      return isWindowClosed ? "released" : "launching";
    case "blocked":
      return isUpdateRequiredNow ? "blocked" : "released";
    case "released":
      return "released";
  }
}

/**
 * Whether the forced-update screen is up. `isLaunchCheckSettled` marks the
 * end of the launch check; `windowMs` closes the window if it never does.
 */
export function useForcedUpdateSession({
  isUpdateRequiredNow,
  isLaunchCheckSettled,
  windowMs = LAUNCH_CHECK_WINDOW_MS,
}: {
  isUpdateRequiredNow: boolean;
  isLaunchCheckSettled: boolean;
  windowMs?: number;
}): boolean {
  const [session, setSession] = useState<ForcedUpdateSession>("launching");
  const [isWindowClosed, setIsWindowClosed] = useState(false);

  useEffect(() => {
    const timeout = setTimeout(() => setIsWindowClosed(true), windowMs);

    return () => clearTimeout(timeout);
  }, [windowMs]);

  const next = advanceForcedUpdateSession(session, {
    isLaunchCheckSettled,
    isWindowClosed,
    isUpdateRequiredNow,
  });

  // Adjusting state while rendering applies the transition in this same render.
  if (next !== session) {
    setSession(next);
  }

  return next === "blocked";
}
