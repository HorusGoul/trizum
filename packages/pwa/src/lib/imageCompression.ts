import imageCompression, { type Options as CompressorOptions } from "browser-image-compression";
import { parse } from "exifr";
import { getLogger } from "#src/lib/log.ts";

export interface ImageCompressionOptions {
  /** Maximum file size in MB (default: 2) */
  maxSizeMB?: number;
  /** Maximum width in pixels (default: 1920) */
  maxWidthOrHeight?: number;
  /** Image quality 0-1 (default: 0.8) */
  initialQuality?: number;
  /** Whether to always convert to JPEG (default: true) */
  alwaysKeepResolution?: boolean;
  /** Whether to use WebWorker for compression (default: false) */
  useWebWorker?: boolean;
  /** Maximum file size in MB before compression is applied (default: 5) */
  maxSizeBeforeCompress?: number;
}

export interface ProcessedImage {
  blob: Blob;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  orientation?: number;
  outputMimeType: string;
  originalMimeType?: string;
  convertedFromHeic: boolean;
}

const DEFAULT_OPTIONS: Required<ImageCompressionOptions> = {
  maxSizeMB: 2,
  maxWidthOrHeight: 1920,
  initialQuality: 0.8,
  alwaysKeepResolution: true,
  useWebWorker: false,
  maxSizeBeforeCompress: 5,
};

const HEIC_MIME_TYPES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

const HEIC_EXTENSIONS = new Set([".heic", ".heif"]);
const logger = getLogger("lib", "imageCompression");

export const imageUploadAccept =
  "image/*,.heic,.heif,image/heic,image/heif,image/heic-sequence,image/heif-sequence";

export const imageCaptureAccept = "image/*";

export type ImageProcessingErrorCode = "heic_conversion_failed" | "image_processing_failed";

type ImageProcessingStage = "normalize" | "decode_and_orient" | "encode" | "compress";

interface ImageProcessingDiagnostics {
  processingStage: ImageProcessingStage;
  imageMimeType: string;
  imageSizeBytes: number;
  isHeic: boolean;
}

export class ImageProcessingError extends Error {
  declare cause?: unknown;
  readonly code: ImageProcessingErrorCode;
  readonly diagnostics?: ImageProcessingDiagnostics;

  constructor(
    code: ImageProcessingErrorCode,
    cause?: unknown,
    diagnostics?: ImageProcessingDiagnostics,
  ) {
    super(diagnostics ? `Image processing failed during ${diagnostics.processingStage}` : code);
    this.name = "ImageProcessingError";
    this.code = code;
    this.cause = cause;
    this.diagnostics = diagnostics;
  }
}

type ParseResult =
  | {
      Orientation?: number;
    }
  | null
  | undefined;

function getFileExtension(fileName: string): string | undefined {
  const lastDot = fileName.lastIndexOf(".");

  if (lastDot < 0) {
    return undefined;
  }

  return fileName.slice(lastDot).toLowerCase();
}

function replaceFileExtension(fileName: string, extension: string): string {
  const lastDot = fileName.lastIndexOf(".");

  if (lastDot < 0) {
    return `${fileName}${extension}`;
  }

  return `${fileName.slice(0, lastDot)}${extension}`;
}

export function isHeicImageFile(blob: Blob): boolean {
  if (HEIC_MIME_TYPES.has(blob.type.toLowerCase())) {
    return true;
  }

  if (!(blob instanceof File)) {
    return false;
  }

  const extension = getFileExtension(blob.name);

  return extension ? HEIC_EXTENSIONS.has(extension) : false;
}

export function isSupportedImageFile(blob: Blob): boolean {
  return blob.type.startsWith("image/") || isHeicImageFile(blob);
}

async function readOrientation(file: File): Promise<number | undefined> {
  try {
    // SAFETY: exifr returns its orientation field for this file; the helper reads only that optional field.
    const exif = (await parse(file)) as ParseResult;

    return exif?.Orientation;
  } catch (exifError) {
    logger.warning("EXIF parsing failed for metadata", { error: exifError });

    return undefined;
  }
}

async function convertHeicImage(file: File): Promise<File> {
  try {
    const { heicTo } = await import("heic-to/csp");

    const convertedBlob = await heicTo({
      blob: file,
      type: "image/jpeg",
      quality: 0.9,
    });

    return new File([convertedBlob], replaceFileExtension(file.name, ".jpg"), {
      type: convertedBlob.type || "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch (error) {
    throw new ImageProcessingError("heic_conversion_failed", error);
  }
}

async function normalizeImageFile(file: File): Promise<{ file: File; convertedFromHeic: boolean }> {
  if (!isHeicImageFile(file)) {
    return {
      file,
      convertedFromHeic: false,
    };
  }

  return {
    file: await convertHeicImage(file),
    convertedFromHeic: true,
  };
}

/**
 * Corrects image orientation based on EXIF data and removes EXIF metadata
 */
async function correctOrientation(
  file: File,
  orientation: number = 1,
): Promise<{ canvas: HTMLCanvasElement; mimeType: string }> {
  const img = new Image();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Could not get canvas context");
  }

  // oxlint-disable-next-line react-doctor/no-create-object-url-without-revoke -- The onload finally and onerror handlers both revoke this exact URL.
  const objectUrl = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    img.onload = () => {
      try {
        // Set canvas dimensions based on orientation
        if (orientation >= 5) {
          canvas.width = img.height;
          canvas.height = img.width;
        } else {
          canvas.width = img.width;
          canvas.height = img.height;
        }

        // Apply transformations based on orientation
        switch (orientation) {
          case 2:
            // Horizontal flip
            ctx.scale(-1, 1);
            ctx.translate(-canvas.width, 0);
            break;
          case 3:
            // 180° rotation
            ctx.translate(canvas.width, canvas.height);
            ctx.rotate(Math.PI);
            break;
          case 4:
            // Vertical flip
            ctx.scale(1, -1);
            ctx.translate(0, -canvas.height);
            break;
          case 5:
            // 90° counter-clockwise + horizontal flip
            ctx.translate(canvas.height, 0);
            ctx.rotate(Math.PI / 2);
            ctx.scale(-1, 1);
            break;
          case 6:
            // 90° clockwise
            ctx.translate(canvas.width, 0);
            ctx.rotate(Math.PI / 2);
            break;
          case 7:
            // 90° clockwise + horizontal flip
            ctx.translate(canvas.height, canvas.width);
            ctx.rotate(Math.PI / 2);
            ctx.scale(-1, 1);
            break;
          case 8:
            // 90° counter-clockwise
            ctx.translate(0, canvas.height);
            ctx.rotate(-Math.PI / 2);
            break;
          default:
            // No transformation needed
            break;
        }

        // Draw the image
        ctx.drawImage(img, 0, 0);

        // Determine the best output format
        const mimeType = getBestMimeType(file.type);

        resolve({ canvas, mimeType });
      } catch (error) {
        if (error instanceof Error) {
          reject(error);
        } else {
          reject(new Error("Unknown error while correcting orientation"));
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Failed to load image"));
    };

    img.src = objectUrl;
  });
}

/**
 * Determines the best MIME type for output based on input type and browser support
 */
function getBestMimeType(inputType: string): string {
  // If input is WebP and browser supports it, keep WebP
  if (inputType === "image/webp" && supportsImageFormat("image/webp")) {
    return "image/webp";
  }

  // If input is PNG and browser supports it, keep PNG for transparency support
  if (inputType === "image/png" && supportsImageFormat("image/png")) {
    return "image/png";
  }

  // If input is GIF and browser supports it, keep GIF for animation support
  if (inputType === "image/gif" && supportsImageFormat("image/gif")) {
    return "image/gif";
  }

  // Default to JPEG for everything else (JPEG, BMP, etc.)
  return "image/jpeg";
}

/**
 * Checks if the browser supports a specific image format
 */
function supportsImageFormat(mimeType: string): boolean {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  if (!ctx) return false;

  // Test if the browser can convert to this format
  try {
    canvas.toBlob(() => {}, mimeType, 0.9);

    return true;
  } catch {
    return false;
  }
}

function encodeCanvas(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mimeType, quality));
}

/**
 * Safely converts canvas to blob with fallback for unsupported formats
 */
async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number = 0.9,
): Promise<Blob> {
  const blob = await encodeCanvas(canvas, mimeType, quality);

  // Browsers that cannot encode a format produce a PNG instead of failing. Safari
  // does this for WebP, and a photo stored as PNG is many times larger.
  const isUnsupportedWebp = mimeType === "image/webp" && blob?.type !== mimeType;

  if (blob && !isUnsupportedWebp) return blob;

  if (mimeType !== "image/jpeg") {
    logger.warning("Failed to convert image to {mimeType}; falling back to JPEG", { mimeType });
    fillTransparency(canvas);

    const fallbackBlob = await encodeCanvas(canvas, "image/jpeg", quality);

    if (fallbackBlob) return fallbackBlob;
  }

  throw new Error("Failed to convert canvas to blob");
}

/** Paints white behind the image: JPEG has no transparency and would turn it black. */
function fillTransparency(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");

  if (!ctx) return;

  // The context still carries the orientation transform.
  ctx.resetTransform();
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

/**
 * Processes an image file: corrects orientation (removes EXIF data in the process) and compresses
 */
export async function processImage(
  file: File,
  options: ImageCompressionOptions = {},
  compress: (file: File, options: CompressorOptions) => Promise<File> = imageCompression,
): Promise<ProcessedImage> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const originalSize = file.size;
  const originalMimeType = file.type || undefined;

  // If it's not an image-like upload, return it as-is
  if (!isSupportedImageFile(file)) {
    return {
      blob: file,
      originalSize,
      compressedSize: originalSize,
      compressionRatio: 1,
      outputMimeType: file.type,
      originalMimeType,
      convertedFromHeic: false,
    };
  }

  let processingStage: ImageProcessingStage = "normalize";

  try {
    const originalOrientation = await readOrientation(file);
    const { file: normalizedFile, convertedFromHeic } = await normalizeImageFile(file);

    const normalizedOrientation =
      normalizedFile === file ? originalOrientation : await readOrientation(normalizedFile);

    processingStage = "decode_and_orient";

    // First, correct orientation and remove EXIF data
    const { canvas: correctedCanvas, mimeType } = await correctOrientation(
      normalizedFile,
      normalizedOrientation ?? 1,
    );

    processingStage = "encode";

    // Convert canvas to blob (this removes EXIF data)
    const correctedBlob = await canvasToBlob(correctedCanvas, mimeType, 0.9);

    // Re-encoding can grow a small upload past the limit, so check both sizes
    const needsCompression =
      Math.max(originalSize, correctedBlob.size) > opts.maxSizeBeforeCompress * 1024 * 1024;

    let finalBlob: Blob;
    let compressedSize: number;

    if (needsCompression) {
      // Convert blob to file for compression
      const correctedFile = new File([correctedBlob], normalizedFile.name, {
        type: correctedBlob.type || mimeType,
        lastModified: normalizedFile.lastModified,
      });

      processingStage = "compress";

      // Compress the image
      const compressedFile = await compress(correctedFile, {
        maxSizeMB: opts.maxSizeMB,
        maxWidthOrHeight: opts.maxWidthOrHeight,
        initialQuality: opts.initialQuality,
        alwaysKeepResolution: opts.alwaysKeepResolution,
        useWebWorker: opts.useWebWorker,
      });

      finalBlob = compressedFile;
      compressedSize = compressedFile.size;
    } else {
      finalBlob = correctedBlob;
      compressedSize = correctedBlob.size;
    }

    return {
      blob: finalBlob,
      originalSize,
      compressedSize,
      compressionRatio: originalSize / compressedSize,
      orientation: originalOrientation,
      outputMimeType: finalBlob.type || mimeType,
      originalMimeType,
      convertedFromHeic,
    };
  } catch (error) {
    // Keep a stable, own-property error title even when a dependency throws an
    // accessor-backed exception. The original cause remains available for debugging.
    const failure = new ImageProcessingError(
      error instanceof ImageProcessingError ? error.code : "image_processing_failed",
      error,
      {
        processingStage,
        imageMimeType: file.type || "unspecified",
        imageSizeBytes: file.size,
        isHeic: isHeicImageFile(file),
      },
    );

    logger.warning("Image processing failed", { error: failure, ...failure.diagnostics });
    throw failure;
  }
}

/**
 * Creates a configuration object for different use cases
 */
export const compressionPresets = {
  /** High quality, larger file size */
  high: {
    maxSizeMB: 5,
    maxWidthOrHeight: 2560,
    initialQuality: 0.9,
    maxSizeBeforeCompress: 10,
  } satisfies ImageCompressionOptions,

  /** Balanced quality and file size (default) */
  balanced: {
    maxSizeMB: 2,
    maxWidthOrHeight: 1920,
    initialQuality: 0.8,
    maxSizeBeforeCompress: 5,
  } satisfies ImageCompressionOptions,

  /** High compression, smaller file size */
  compressed: {
    maxSizeMB: 1,
    maxWidthOrHeight: 1280,
    initialQuality: 0.6,
    maxSizeBeforeCompress: 3,
  } satisfies ImageCompressionOptions,

  /** Maximum compression for very small file sizes */
  maximum: {
    maxSizeMB: 0.5,
    maxWidthOrHeight: 800,
    initialQuality: 0.4,
    maxSizeBeforeCompress: 1,
  } satisfies ImageCompressionOptions,
} as const;

/**
 * Convenience function to process an image with a specific preset
 */
export async function processImageWithPreset(
  file: File,
  preset: keyof typeof compressionPresets = "balanced",
): Promise<ProcessedImage> {
  return processImage(file, compressionPresets[preset]);
}

/**
 * Convenience function to process an image with custom settings
 */
export async function processImageWithCustomSettings(
  file: File,
  maxSizeMB: number = 2,
  maxWidthOrHeight: number = 1920,
  quality: number = 0.8,
): Promise<ProcessedImage> {
  return processImage(file, {
    maxSizeMB,
    maxWidthOrHeight,
    initialQuality: quality,
    maxSizeBeforeCompress: maxSizeMB * 2.5, // Compress if 2.5x larger than target
  });
}
