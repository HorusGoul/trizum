import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";

// Immutable releases. Verify before decoding, including on cache hits.
export const sources = {
  "cord.zip": {
    url: "https://raw.githubusercontent.com/Nextia-Intelligence/nextia-learning-labs/efb3a7c9e2c79c07b45e72cf06ccad16525e5308/C13/read-real-receipts/data/cord-v2-test-sample.zip",
    sha256: "2dd48e2cc1412d4cdcb41314f1ccad70901fc0c3f8126f7cf1554ed3fab3a900",
    credit:
      "CORD v2 by NAVER CLOVA (Park et al., 2019), test JPEG conversion by Nextia Learning. CC BY 4.0. https://github.com/clovaai/cord",
  },
  "pt-images.zip": {
    url: "https://zenodo.org/records/6371710/files/1_Images.zip?download=1",
    sha256: "9d734c0e41d88205521574d94d6b6e8b82b8ff73cf4d65a4cca811a7d62826bd",
    credit:
      "Francisco Cruz and Mauro Castelli. Invoices and receipts. CC BY 4.0. https://doi.org/10.5281/zenodo.6371710",
  },
  "pt-labels.zip": {
    url: "https://zenodo.org/records/6371710/files/2_Annotations_Json.zip?download=1",
    sha256: "213b626de4566b4d9776d3b038a52cbaf4bcca55ec27460c13ca9072f94e2c51",
    credit: "Cruz and Castelli, CC BY 4.0, https://doi.org/10.5281/zenodo.6371710",
  },
  "restaurant.zip": {
    url: "https://zenodo.org/records/13688441/files/Dataset.zip?download=1",
    sha256: "2dfd2c78841aaebfc9ef383582571a9a085a3905d761e6b3382908c43e708fcf",
    credit:
      "Auad, Alves, Kakizaki, Reis and Silva (2024). A Filtering and Image Preparation Approach to Enhance OCR for Fiscal Receipts. CC BY 4.0. https://doi.org/10.5281/zenodo.13688441. Original SRD photos from ExpressExpense.com (MIT).",
  },
  "synthetic.parquet": {
    url: "https://huggingface.co/datasets/albertobarnabo/synthetic-receipts-ocr/resolve/ed46e02b9b1136f6b54847c1d4bce9e94d11e55c/data/eval-00000-of-00002.parquet",
    sha256: "f18570249bbb827b0c7c80887daab1caaa64ec03e676e6f640944dbcdd40ba66",
    credit:
      "albertobarnabo/synthetic-receipts-ocr. Apache 2.0. https://huggingface.co/datasets/albertobarnabo/synthetic-receipts-ocr",
  },
};

export class DatasetError extends Error {}

export function sha(data: Uint8Array | string) {
  return createHash("sha256").update(data).digest("hex");
}

export async function archive(name: keyof typeof sources, cache = "private/cache", send = fetch) {
  const file = join(cache, name);
  const { url, sha256 } = sources[name];
  const cached = existsSync(file);
  let bytes: Uint8Array;

  if (cached) bytes = await readFile(file);
  else {
    process.stdout.write("Downloading " + name + "\n");

    const result = await send(url, {
      headers: { "User-Agent": "trizum/1.0 (receipt-benchmark; https://trizum.app)" },
      signal: AbortSignal.timeout(600_000),
    }).catch(() => {
      throw new DatasetError("Network error downloading " + name);
    });

    if (!result.ok)
      throw new DatasetError("Could not download " + name + " (HTTP " + result.status + ")");
    bytes = new Uint8Array(await result.arrayBuffer());
  }

  if (sha(bytes) !== sha256)
    throw new DatasetError(
      "SHA-256 mismatch for " +
        name +
        ". Check the source revision and remove the corrupt cached file before retrying.",
    );

  if (!cached) {
    await mkdir(cache, { recursive: true, mode: 0o700 });
    const tmp = file + "." + process.pid + ".part";

    try {
      await writeFile(tmp, bytes, { mode: 0o600 });
      await rename(tmp, file);
    } finally {
      await rm(tmp, { force: true });
    }
  }

  return bytes;
}
