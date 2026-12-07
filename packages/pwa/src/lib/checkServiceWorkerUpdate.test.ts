import { expect, test, vi } from "vite-plus/test";
import {
  applyServiceWorkerUpdate,
  checkServiceWorkerUpdate,
  settleServiceWorkerUpdate,
} from "./checkServiceWorkerUpdate.ts";

test.each([
  new DOMException("Operation has been aborted", "AbortError"),
  new TypeError("An unknown error occurred when fetching the script"),
  new TypeError("Not found"),
])("handles an update check failure and permits a later retry: %s", async (error) => {
  const update = vi.fn<() => Promise<ServiceWorkerRegistration>>();
  const registration = { update };
  update.mockRejectedValueOnce(error);
  // SAFETY: The check ignores the resolved registration; only promise settlement is exercised.
  update.mockResolvedValueOnce({} as ServiceWorkerRegistration);

  await expect(checkServiceWorkerUpdate(registration)).resolves.toBeUndefined();
  await expect(checkServiceWorkerUpdate(registration)).resolves.toBeUndefined();
  expect(update).toHaveBeenCalledTimes(2);
});

test("accepts an unavailable registration", async () => {
  await expect(checkServiceWorkerUpdate(undefined)).resolves.toBeUndefined();
  await expect(checkServiceWorkerUpdate(null)).resolves.toBeUndefined();
});

class FakeWorker extends EventTarget {
  constructor(public state: ServiceWorkerState) {
    super();
  }

  moveTo(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

function createRegistration({
  active = new FakeWorker("activated"),
  installing = null,
  waiting = null,
}: {
  active?: FakeWorker | null;
  installing?: FakeWorker | null;
  waiting?: FakeWorker | null;
} = {}) {
  return {
    active,
    installing,
    waiting,
    // SAFETY: The launch check ignores the resolved registration; only settlement matters.
    update: vi.fn<() => Promise<ServiceWorkerRegistration>>(
      async () => ({}) as ServiceWorkerRegistration,
    ),
  };
}

test("finds a worker that is already waiting at launch", async () => {
  const registration = createRegistration({ waiting: new FakeWorker("installed") });

  await expect(settleServiceWorkerUpdate(registration)).resolves.toBe(true);
  expect(registration.update).toHaveBeenCalledOnce();
});

test("waits for an installing worker to reach waiting", async () => {
  const installing = new FakeWorker("installing");
  const registration = createRegistration({ installing });
  let settled: boolean | undefined;
  const result = settleServiceWorkerUpdate(registration).then((value) => (settled = value));

  await Promise.resolve();
  await Promise.resolve();
  expect(settled).toBeUndefined();

  registration.installing = null;
  registration.waiting = installing;
  installing.moveTo("installed");

  await expect(result).resolves.toBe(true);
});

test("settles without an update when the installing worker fails", async () => {
  const installing = new FakeWorker("installing");
  const registration = createRegistration({ installing });
  const result = settleServiceWorkerUpdate(registration);

  registration.installing = null;
  installing.moveTo("redundant");

  await expect(result).resolves.toBe(false);
});

test("does not treat a first install as an update", async () => {
  const registration = createRegistration({ active: null, waiting: new FakeWorker("installed") });

  await expect(settleServiceWorkerUpdate(registration)).resolves.toBe(false);
});

test("asks a waiting worker to take over and reloads once it has activated", async () => {
  const waiting = new FakeWorker("installed");
  const activateWaitingWorker = vi.fn<() => Promise<void>>(async () => {});
  const reload = vi.fn<() => void>();

  const applied = applyServiceWorkerUpdate({
    registration: { waiting },
    activateWaitingWorker,
    reload,
  });

  await Promise.resolve();
  await Promise.resolve();
  expect(activateWaitingWorker).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();

  waiting.state = "activated";
  waiting.dispatchEvent(new Event("statechange"));
  await applied;

  expect(reload).toHaveBeenCalledOnce();
});

test("reloads anyway when the worker never reports activation", async () => {
  vi.useFakeTimers();

  try {
    const reload = vi.fn<() => void>();

    const applied = applyServiceWorkerUpdate({
      registration: { waiting: new FakeWorker("installed") },
      activateWaitingWorker: async () => {},
      reload,
      activationTimeoutMs: 1_000,
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(reload).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await applied;
    expect(reload).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test.each([null, { waiting: null }])(
  "reloads into a worker that already activated: %o",
  async (registration) => {
    const activateWaitingWorker = vi.fn<() => Promise<void>>(async () => {});
    const reload = vi.fn<() => void>();

    await applyServiceWorkerUpdate({ registration, activateWaitingWorker, reload });

    expect(reload).toHaveBeenCalledOnce();
    expect(activateWaitingWorker).not.toHaveBeenCalled();
  },
);
