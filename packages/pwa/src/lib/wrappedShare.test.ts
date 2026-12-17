import { describe, expect, it, vi } from "vite-plus/test";
import { blobToBase64 } from "./nativeMediaShare.ts";
import {
  saveWrappedImage,
  shareWrappedImage,
  type WrappedSharePlatformDeps,
} from "./wrappedShare.ts";

function createTestDeps(
  overrides: Partial<WrappedSharePlatformDeps> = {},
): WrappedSharePlatformDeps {
  return {
    isNativePlatform: vi.fn<() => boolean>(() => false),
    isNativeMediaShareAvailable: vi.fn<() => boolean>(() => false),
    writeNativeShareImage: vi.fn<(blob: Blob, fileName: string) => Promise<string>>(
      async (_blob, fileName) => `file:///cache/wrapped-share/${fileName}`,
    ),
    saveImageToNativeGallery: vi.fn<(blob: Blob, fileName: string) => Promise<void>>(
      async () => undefined,
    ),
    nativeShare: vi.fn<WrappedSharePlatformDeps["nativeShare"]>(async () => undefined),
    webShare: null,
    download: vi.fn<(blob: Blob, fileName: string) => void>(),
    ...overrides,
  };
}

describe("wrappedShare native and web share/save flows", () => {
  const sampleBlob = new Blob(["fake-png-bytes"], { type: "image/png" });
  const fileName = "trizum-wrapped-2026-trip-cover.png";

  it("encodes a Blob to raw base64 without a data URL prefix", async () => {
    const encoded = await blobToBase64(sampleBlob);

    expect(encoded).toBe(btoa("fake-png-bytes"));
  });

  it("uses native Capacitor Share with a cached file URI on native platforms", async () => {
    const deps = createTestDeps({
      isNativePlatform: () => true,
      isNativeMediaShareAvailable: () => true,
    });

    const outcome = await shareWrappedImage(
      {
        blob: sampleBlob,
        fileName,
        title: "Trip · 2026 Wrapped",
        text: "Our 2026 recap",
      },
      deps,
    );

    expect(outcome).toBe("shared");
    expect(deps.writeNativeShareImage).toHaveBeenCalledWith(sampleBlob, fileName);
    expect(deps.nativeShare).toHaveBeenCalledWith({
      title: "Trip · 2026 Wrapped",
      text: "Our 2026 recap",
      files: [`file:///cache/wrapped-share/${fileName}`],
      dialogTitle: "Trip · 2026 Wrapped",
    });
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("treats native Share cancellation as cancelled without throwing", async () => {
    const deps = createTestDeps({
      isNativePlatform: () => true,
      isNativeMediaShareAvailable: () => true,
      nativeShare: vi.fn<WrappedSharePlatformDeps["nativeShare"]>(async () => {
        throw new Error("Share canceled");
      }),
    });

    const outcome = await shareWrappedImage(
      {
        blob: sampleBlob,
        fileName,
        title: "Trip · 2026 Wrapped",
        text: "Our 2026 recap",
      },
      deps,
    );

    expect(outcome).toBe("cancelled");
  });

  it("uses Web Share API on web when file sharing is supported", async () => {
    const webShareFn = vi.fn<(data?: ShareData) => Promise<void>>(async () => undefined);
    const canShareFn = vi.fn<(data?: ShareData) => boolean>(() => true);

    const deps = createTestDeps({
      webShare: { canShare: canShareFn, share: webShareFn },
    });

    const outcome = await shareWrappedImage(
      {
        blob: sampleBlob,
        fileName,
        title: "Trip · 2026 Wrapped",
        text: "Our 2026 recap",
      },
      deps,
    );

    expect(outcome).toBe("shared");
    expect(canShareFn).toHaveBeenCalledTimes(1);
    expect(webShareFn).toHaveBeenCalledTimes(1);
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("treats Web Share AbortError as cancelled", async () => {
    const deps = createTestDeps({
      webShare: {
        canShare: () => true,
        share: async () => {
          throw new DOMException("User cancelled", "AbortError");
        },
      },
    });

    const outcome = await shareWrappedImage(
      {
        blob: sampleBlob,
        fileName,
        title: "Trip · 2026 Wrapped",
        text: "Our 2026 recap",
      },
      deps,
    );

    expect(outcome).toBe("cancelled");
  });

  it("falls back to browser download on web when file Web Share is unavailable", async () => {
    const deps = createTestDeps({ webShare: {} });

    const outcome = await shareWrappedImage(
      {
        blob: sampleBlob,
        fileName,
        title: "Trip · 2026 Wrapped",
        text: "Our 2026 recap",
      },
      deps,
    );

    expect(outcome).toBe("downloaded");
    expect(deps.download).toHaveBeenCalledWith(sampleBlob, fileName);
  });

  it("saves to the native photo library on native platforms", async () => {
    const deps = createTestDeps({
      isNativePlatform: () => true,
      isNativeMediaShareAvailable: () => true,
    });

    const outcome = await saveWrappedImage({ blob: sampleBlob, fileName }, deps);

    expect(outcome).toBe("saved-to-photos");
    expect(deps.saveImageToNativeGallery).toHaveBeenCalledWith(sampleBlob, fileName);
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("downloads via browser anchor on web when saving", async () => {
    const deps = createTestDeps();

    const outcome = await saveWrappedImage({ blob: sampleBlob, fileName }, deps);

    expect(outcome).toBe("downloaded");
    expect(deps.download).toHaveBeenCalledWith(sampleBlob, fileName);
  });
});
