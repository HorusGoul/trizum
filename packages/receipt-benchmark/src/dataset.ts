import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { receiptSchema } from "../../pwa/src/lib/api/receiptContract";
import { isCurrencyCode } from "../../pwa/src/lib/money";

const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .refine(isCurrencyCode);

const normalized = z.number().min(0).max(1);

const sample = z
  .strictObject({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    tags: z.array(z.string().regex(/^[a-z0-9-]+$/)).default([]),
    locale: z.enum(["en", "es"]).default("en"),
    partyCurrency: currency.default("EUR"),
    image: z.string().min(1).optional(),
    lines: z.array(z.string().max(48)).min(1).max(48).optional(),
    ocr: z
      .strictObject({
        failure: z.enum(["timeout", "error"]).optional(),
        platform: z.enum(["ios", "android", "macos-accurate", "macos-fast"]),
        imageDigest: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        ms: z.number().nonnegative(),
        lines: z.array(
          z.strictObject({ text: z.string(), x: normalized, y: normalized, height: normalized }),
        ),
      })
      .optional(),
    expected: z
      .strictObject({
        total: receiptSchema.shape.total.optional(),
        currency: currency.nullable().optional(),
        titles: z.array(z.string().min(1)).optional(),
        items: receiptSchema.shape.items.optional(),
      })
      .refine((label) => label.total !== undefined || label.items !== undefined),
  })
  .refine((row) => Boolean(row.image) !== Boolean(row.lines));

export const datasetSchema = z
  .array(sample)
  .min(1)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length);

export type Sample = z.infer<typeof sample>;

export async function dataset(path: string) {
  const raw = await readFile(path, "utf8");
  const samples = datasetSchema.parse(JSON.parse(raw));

  return { samples, digest: createHash("sha256").update(raw).digest("hex") };
}

export async function prepare(sample: Sample, manifest: string) {
  let source: Buffer;

  if (sample.lines) {
    const rows = sample.lines.map((line, i) => {
      const text = line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

      return `<text x="44" y="${84 + i * 50}" xml:space="preserve">${text}</text>`;
    });

    source = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="${126 + rows.length * 50}"><rect width="100%" height="100%" fill="white"/><g font-family="monospace" font-size="35">${rows.join("")}</g></svg>`,
    );
  } else {
    source = await readFile(resolve(dirname(manifest), sample.image ?? ""));

    if (source.length > 8 * 1024 * 1024) throw new Error("Oversized image");
    const { format } = await sharp(source).metadata();

    if (!format || !["jpeg", "png", "webp"].includes(format)) throw new Error("Invalid raster");
  }

  for (const [edge, quality] of [
    [3072, 85],
    [2048, 80],
  ]) {
    const bytes = await sharp(source, { limitInputPixels: 100_000_000 })
      .autoOrient()
      .resize(edge, edge, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg({ quality })
      .toBuffer();

    if (bytes.length <= 4 * 1024 * 1024)
      return `data:image/jpeg;base64,${bytes.toString("base64")}`;
  }

  throw new Error("Oversized JPEG");
}
