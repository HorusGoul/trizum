import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeMediaSharePlugin {
  writeShareImage(options: { base64: string; fileName: string }): Promise<{ uri: string }>;
  saveImageToGallery(options: {
    base64: string;
    fileName: string;
    mimeType?: string;
  }): Promise<{ saved: boolean; uri?: string }>;
}

const NativeMediaShare = registerPlugin<NativeMediaSharePlugin>("NativeMediaShare");

const BASE64_CHUNK_SIZE = 0x8000;

/** Encodes a Blob as raw base64 (without a `data:...;base64,` prefix) for Capacitor bridge calls. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];

  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + BASE64_CHUNK_SIZE);

    chunks.push(String.fromCharCode(...slice));
  }

  return btoa(chunks.join(""));
}

export function isNativeMediaShareAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("NativeMediaShare");
}

export async function writeNativeShareImage(blob: Blob, fileName: string): Promise<string> {
  const base64 = await blobToBase64(blob);
  const { uri } = await NativeMediaShare.writeShareImage({ base64, fileName });

  return uri;
}

export async function saveImageToNativeGallery(blob: Blob, fileName: string): Promise<void> {
  const base64 = await blobToBase64(blob);

  await NativeMediaShare.saveImageToGallery({
    base64,
    fileName,
    mimeType: blob.type || "image/png",
  });
}
