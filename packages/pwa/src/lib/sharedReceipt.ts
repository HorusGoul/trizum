import type { RouterHistory } from "@trizum/router";
import { encodeBlob } from "#src/models/media.ts";
import { compressionPresets, processImage } from "./imageCompression.ts";

export interface SharedReceipt {
  id: string;
  image: string;
  blob: Blob;
}

export async function prepareSharedReceipt(file: File): Promise<SharedReceipt> {
  if (
    !/^image\/(jpeg|jpg|png|webp|heic|heif|avif|gif)$/i.test(file.type) ||
    !file.size ||
    file.size > 16 * 1024 * 1024
  ) {
    throw new Error("Unsupported shared photo");
  }

  const { blob } = await processImage(file, compressionPresets.balanced);

  return {
    id: crypto.randomUUID(),
    image: `data:${blob.type};base64,${await encodeBlob(blob)}`,
    blob,
  };
}

// The URL carries only a one-use key. Never serialize the photo into navigation
// state, storage or an Automerge document while the expense is unfinished.
export function createReceiptHandoff() {
  let pending: SharedReceipt | undefined;
  let destination: string | undefined;
  let unsubscribe: (() => void) | undefined;

  function clear() {
    pending = undefined;
    destination = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
  }

  return {
    open(
      receipt: SharedReceipt,
      history: Pick<RouterHistory, "push" | "replace" | "location" | "subscribe">,
    ) {
      clear();
      pending = receipt;
      const href = `/share-receipt?receipt=${receipt.id}`;
      unsubscribe = history.subscribe(({ location }) => {
        if (
          new URLSearchParams(location.search).get("receipt") !== receipt.id ||
          (location.pathname !== "/share-receipt" &&
            location.pathname !== `/party/${destination}/add`)
        )
          clear();
      });

      if (history.location.pathname === "/share-receipt") history.replace(href);
      else history.push(href);
    },
    read(id?: string, partyId?: string) {
      return pending?.id === id && destination === partyId ? pending : undefined;
    },
    select(id: string, partyId: string) {
      if (pending?.id !== id || destination) return false;
      destination = partyId;

      return true;
    },
    consume(id: string) {
      if (pending?.id === id) clear();
    },
  };
}

export const receiptHandoff = createReceiptHandoff();
