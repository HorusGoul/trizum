import { getLogger } from "./log.ts";

const logger = getLogger("lib", "serviceWorkerUpdate");

export async function checkServiceWorkerUpdate(
  registration: Pick<ServiceWorkerRegistration, "update"> | null | undefined,
): Promise<void> {
  try {
    await registration?.update();
  } catch (error) {
    // A failed check leaves the active worker usable. A later check can retry.
    logger.warning("Service worker update check failed", { error });
  }
}

interface InstallingWorker extends EventTarget {
  readonly state: ServiceWorkerState;
}

/** The parts of a `ServiceWorkerRegistration` the launch check reads. */
interface UpdatableRegistration extends Pick<ServiceWorkerRegistration, "update"> {
  readonly active: object | null;
  readonly installing: InstallingWorker | null;
  readonly waiting: object | null;
}

/**
 * Checks for a new worker and, if one is still installing, waits until it is
 * installed or fails. Resolves whether a new worker is waiting to replace the
 * active one: a first install (no active worker) is not an update.
 */
export async function settleServiceWorkerUpdate(
  registration: UpdatableRegistration,
): Promise<boolean> {
  await checkServiceWorkerUpdate(registration);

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

  return registration.active !== null && registration.waiting !== null;
}

/**
 * Moves the page to the new worker. A waiting worker is told to take over,
 * which reloads the page. If none is waiting, the new worker already
 * activated (a tab opened before any worker controlled it), so there is
 * nothing to message and a reload is enough.
 */
export async function applyServiceWorkerUpdate({
  registration,
  activateWaitingWorker,
  reload = () => window.location.reload(),
}: {
  registration: { readonly waiting: object | null } | null;
  activateWaitingWorker: () => Promise<void>;
  reload?: () => void;
}): Promise<void> {
  if (!registration?.waiting) {
    reload();

    return;
  }

  await activateWaitingWorker();
}
