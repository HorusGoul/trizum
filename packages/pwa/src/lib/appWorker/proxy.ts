import "../../polyfills/promiseWithResolvers.ts";
import type { PeerId, StorageAdapterInterface } from "@automerge/automerge-repo/slim";
import { defineProxy } from "comctx";
import type { DocumentHeads, RecalculateBalancesRequest } from "./balanceSync.ts";

export interface AppWorkerInitializeOptions {
  mainPeerId: PeerId;
  repoPort: MessagePort;
  useSharedStorage?: boolean;
  wssUrl: string;
  isOfflineOnly: boolean;
}

export interface AppWorkerApi {
  initialize(options: AppWorkerInitializeOptions): Promise<void>;
  /** False means a required chunk was unavailable and no balances were written. */
  recalculateBalances(request: RecalculateBalancesRequest): Promise<DocumentHeads[] | false>;
}

const proxyOptions = {
  namespace: "__trizum_app_worker__",
  transfer: true,
  // Module/WASM startup and synchronous work can delay a healthy worker's heartbeat.
  heartbeatTimeout: 10_000,
};

// SAFETY: This factory is never provided on the client side; comctx injects the AppWorkerApi implemented by the matching worker provider.
export const [, injectAppWorker] = defineProxy(() => ({}) as AppWorkerApi, proxyOptions);

export function defineAppWorkerProvider(factory: () => AppWorkerApi) {
  const [provideAppWorker] = defineProxy(factory, proxyOptions);

  return provideAppWorker;
}

// The worker has no Capacitor bridge. The main thread installs this provider
// before initialization. Keep buffers cloneable for subsequent Automerge saves.
export const [provideStorage, injectStorage] = defineProxy(
  (storage: StorageAdapterInterface) => storage,
  { namespace: "__trizum_storage__", heartbeatCheck: false, transfer: false },
);
