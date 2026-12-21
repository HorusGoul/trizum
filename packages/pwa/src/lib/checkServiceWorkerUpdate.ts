import type { UpdateCheckResult } from "#src/components/UpdateContext.tsx";
import { getLogger } from "./log.ts";

const logger = getLogger("lib", "serviceWorkerUpdate");

export async function checkServiceWorkerUpdate(
  registration: Pick<ServiceWorkerRegistration, "update"> | null | undefined,
): Promise<boolean> {
  if (!registration) return false;

  try {
    await registration.update();

    return true;
  } catch (error) {
    // A failed check leaves the active worker usable. A later check can retry.
    logger.warning("Service worker update check failed", { error });

    return false;
  }
}

interface InstallingWorker extends EventTarget {
  readonly state: ServiceWorkerState;
}

/** The worker states needed by launch and manual checks. */
interface UpdatableRegistration extends Pick<ServiceWorkerRegistration, "update"> {
  readonly active: object | null;
  readonly installing: InstallingWorker | null;
  readonly waiting: object | null;
}

/**
 * Checks for a new worker and, if one is still installing, waits until it is
 * installed or fails. Only offer a waiting worker when it can replace an
 * active worker. This excludes the first install.
 */
export async function settleServiceWorkerUpdate(
  registration: UpdatableRegistration,
): Promise<UpdateCheckResult> {
  const checked = await checkServiceWorkerUpdate(registration);

  const installing = registration.installing;

  if (installing) {
    await new Promise<void>((resolve) => {
      function onStateChange() {
        if (installing?.state === "installing") return;

        installing?.removeEventListener("statechange", onStateChange);
        resolve();
      }

      installing.addEventListener("statechange", onStateChange);
      onStateChange();
    });
  }

  if (registration.active && registration.waiting) return "available";

  if (!checked || installing?.state === "redundant") return "failed";

  return "current";
}

/** How long a worker told to take over may take before the page reloads anyway. */
const ACTIVATION_TIMEOUT_MS = 4_000;

/**
 * Moves the page to the new worker. A waiting worker is told to take over and
 * the page reloads once it has activated. The reload is done here as well as
 * by the PWA plugin, which skips it for a tab no worker controlled and can
 * miss a worker that installed a moment ago. If none is waiting, the new
 * worker already activated, so a reload is enough.
 */
export async function applyServiceWorkerUpdate({
  registration,
  activateWaitingWorker,
  reload = () => window.location.reload(),
  activationTimeoutMs = ACTIVATION_TIMEOUT_MS,
}: {
  registration: { readonly waiting: InstallingWorker | null } | null;
  activateWaitingWorker: () => Promise<void>;
  reload?: () => void;
  activationTimeoutMs?: number;
}): Promise<void> {
  const waiting = registration?.waiting;

  if (!waiting) {
    reload();

    return;
  }

  await activateWaitingWorker();

  await new Promise<void>((resolve) => {
    const timeout = setTimeout(finish, activationTimeoutMs);

    function finish() {
      clearTimeout(timeout);
      waiting?.removeEventListener("statechange", onStateChange);
      resolve();
    }

    function onStateChange() {
      if (waiting?.state === "activated" || waiting?.state === "redundant") finish();
    }

    waiting.addEventListener("statechange", onStateChange);
    onStateChange();
  });

  reload();
}
