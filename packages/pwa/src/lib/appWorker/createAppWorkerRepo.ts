import { Repo } from "@automerge/automerge-repo";
import type { NetworkAdapterInterface, PeerId } from "@automerge/automerge-repo/slim";
import { MessageChannelNetworkAdapter } from "@automerge/automerge-repo-network-messagechannel";
import { BrowserWebSocketClientAdapter } from "@automerge/automerge-repo-network-websocket";
import { createRecoveringStorage } from "@trizum/storage";
import { WorkerAdapter, type WorkerEndpoint } from "./WorkerAdapter.ts";
import { injectStorage, type AppWorkerInitializeOptions } from "./proxy.ts";

declare const self: WorkerEndpoint;

export function createAppWorkerRepo(options: AppWorkerInitializeOptions) {
  const network: NetworkAdapterInterface[] = [new MessageChannelNetworkAdapter(options.repoPort)];

  if (!options.isOfflineOnly) {
    network.push(new BrowserWebSocketClientAdapter(options.wssUrl));
  }

  return new Repo({
    storage: options.useSharedStorage
      ? injectStorage(new WorkerAdapter(self))
      : createRecoveringStorage(),
    network,
    shareConfig: workerShareConfig(options.mainPeerId),
  });
}

export function workerShareConfig(mainPeerId: PeerId): Repo["shareConfig"] {
  // An unsolicited sync makes the UI open the document too. Let it initiate
  // sync for the documents it needs, while still announcing to the server.
  return {
    announce: (peerId) => Promise.resolve(peerId !== mainPeerId),
    access: () => Promise.resolve(true),
  };
}
