import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { t } from "@lingui/core/macro";
import { toast } from "sonner";
import type { RouterHistory } from "@trizum/router";
import { decodeBlob } from "#src/models/media.ts";
import { listenForAppState } from "./nativeAppLifecycle.ts";
import { prepareSharedReceipt, receiptHandoff } from "./sharedReceipt.ts";

interface SharedPhotoPlugin {
  take(): Promise<{ data?: string; type?: string }>;
  addListener(event: "photoAvailable", listener: () => void): Promise<PluginListenerHandle>;
}

const SharedPhoto = registerPlugin<SharedPhotoPlugin>("SharedPhoto");

export function listenForSharedPhotos(history: RouterHistory) {
  let latest = 0;

  async function receive(read: () => Promise<File | undefined>) {
    try {
      const file = await read();

      if (!file) return;
      const sequence = ++latest;
      const receipt = await prepareSharedReceipt(file);

      if (sequence === latest) receiptHandoff.open(receipt, history);
    } catch {
      toast.error(t`Could not open the shared photo. Try sharing one image again.`);
    }
  }

  if (Capacitor.isNativePlatform()) {
    function take() {
      void receive(async () => {
        const { data, type } = await SharedPhoto.take();

        if (!data || !type) return;

        return new File([decodeBlob(data, type)], "receipt", { type });
      });
    }

    const listener =
      Capacitor.getPlatform() === "android"
        ? SharedPhoto.addListener("photoAvailable", take)
        : listenForAppState(({ isActive }) => {
            if (isActive) take();
          });

    void listener.then(take);
  } else {
    const key = new URLSearchParams(window.location.search).get("sharedPhoto");

    if (key) {
      history.replace("/");
      void receive(() => readWebShare(key));
    }
  }
}

async function readWebShare(key: string) {
  const worker = navigator.serviceWorker?.controller;

  if (!worker) throw new Error("Missing share target");
  const { port1, port2 } = new MessageChannel();

  try {
    return await new Promise<File>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Share expired")), 5000);
      port1.onmessage = ({ data }: MessageEvent<unknown>) => {
        clearTimeout(timeout);

        if (data instanceof File) resolve(data);
        else reject(new Error("Missing photo"));
      };

      worker.postMessage({ sharedPhoto: key }, [port2]);
    });
  } finally {
    port1.close();
  }
}
