import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { parquetReadObjects } from "hyparquet";
import { z } from "zod";
import { datasetSchema, type Sample } from "./dataset";
import { sources, archive, sha } from "./sources";

export const collection = z.enum(["all", "cord", "pt", "restaurant", "multilingual"]);

type Source = Exclude<z.infer<typeof collection>, "all">;

interface Entry {
  key: string;
  bytes: Uint8Array;
  expected: Sample["expected"];
  tags: string[];
}

export function pick<T extends { key: string }>(entries: T[], size: number, seed: string) {
  const ranked = entries.map((entry) => ({ entry, rank: sha(seed + "/" + entry.key) }));

  if (ranked.length < size) throw new Error("Insufficient eligible cases");

  return ranked
    .sort((a, b) => (a.rank < b.rank ? -1 : 1))
    .slice(0, size)
    .map((r) => r.entry);
}

// CORD uses both 9.500,00 and 9,500.00. A group of three is a rupiah
// thousands group only in this importer. Never apply this to predictions.
export function rupiah(value?: string) {
  if (!value) return null;
  let amount = value.trim().replace(/^(?:Rp\.?|@|\*)\s*/i, "");

  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{2})?$/.test(amount)) amount = amount.replaceAll(",", "");
  else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{2})?$/.test(amount)) amount = amount.replaceAll(".", "");

  if (!/^\d+(?:[.,]\d{2})?$/.test(amount)) throw new Error("Unexpected CORD price");

  return amount.replace(",", ".");
}

const item = z.object({
  nm: z.string(),
  cnt: z.string().optional(),
  price: z.string().optional(),
  unitprice: z.string().optional(),
});

const cordRow = z.object({
  id: z.string(),
  file: z.string(),
  split: z.string(),
  ground_truth: z.string(),
});

const parse = z.object({
  gt_parse: z.object({
    menu: z.union([item, z.array(item)]),
    total: z.object({ total_price: z.string().optional() }),
  }),
});

async function cord(seed: string) {
  const zip = unzipSync(await archive("cord.zip"));
  const prefix = "cord-v2-test-sample/";

  const lines = strFromU8(zip[prefix + "labels.jsonl"])
    .trim()
    .split("\n");

  const entries = lines.map((line) => {
    const row = cordRow.parse(JSON.parse(line));
    const { gt_parse: gt } = parse.parse(JSON.parse(row.ground_truth));
    const menu = Array.isArray(gt.menu) ? gt.menu : [gt.menu];

    const items = menu.map((i) => ({
      name: i.nm,
      quantity: i.cnt ?? null,
      unitPrice: rupiah(i.unitprice),
      lineTotal: rupiah(i.price),
    }));

    const total = rupiah(gt.total.total_price);
    // Two documented subtotal/total label conflicts, plus five absent labels.
    const disputed = ["cord-test-018", "cord-test-071"].includes(row.id);

    return {
      key: row.id,
      bytes: zip[prefix + row.file],
      tags: [row.split, "items", ...(!total || disputed ? ["check-total"] : [])],
      expected: { items, total: disputed ? undefined : (total ?? undefined) },
    };
  });

  return pick(entries, 100, seed);
}

const ptLabel = z.object({ company: z.string().nullish(), total: z.string().nullish() });

async function portuguese(seed: string) {
  const labels = unzipSync(await archive("pt-labels.zip"));

  const pool = Object.entries(labels).flatMap(([name, data]) => {
    if (!name.endsWith(".txt")) return [];
    const key = name.slice("2_Annotations_Json/".length, -4);
    const label = ptLabel.parse(JSON.parse(strFromU8(data)));
    const total = label.total?.trim().replace(",", ".");
    const merchant = label.company?.trim();

    if (!merchant || !total || !/^\d+\.\d{2}$/.test(total)) return [];

    return [{ key, expected: { total, titles: [merchant] }, tags: ["merchant"] }];
  });

  const selected = pick(pool, 100, seed);
  const path = (key: string) => "1_Images/" + key + ".jpg";
  const wanted = new Set(selected.map((r) => path(r.key)));
  const images = unzipSync(await archive("pt-images.zip"), { filter: (f) => wanted.has(f.name) });

  return selected.map((row) => ({ ...row, bytes: images[path(row.key)] }));
}

export function transcriptTotal(text: string) {
  const matches = Array.from(
    text.matchAll(/^[ \t]*total[ \t]*:?[ \t]*\$?[ \t]*(\d+\.\d{2})[ \t]*\r?$/gim),
  );

  return matches.length === 1 ? matches[0][1] : undefined;
}

async function restaurant(seed: string) {
  const zip = unzipSync(await archive("restaurant.zip"));

  const pool = Object.entries(zip).flatMap(([name, data]) => {
    if (!name.startsWith("Labels/") || !name.endsWith(".txt")) return [];
    const key = name.slice(7, -4);
    const bytes = zip[key + ".jpg"];
    const total = transcriptTotal(strFromU8(data));

    if (!bytes || !total) return [];

    return [{ key, bytes, tags: ["transcript"], expected: { total } }];
  });

  return pick(pool, 50, seed);
}

const syntheticRow = z.object({
  id: z.string(),
  image_photo: z.object({ bytes: z.instanceof(Uint8Array) }),
  fields: z.string(),
});

const syntheticFields = z.object({
  merchant: z.string(),
  locale: z.string(),
  total: z.number(),
  currency: z.enum(["USD", "GBP", "EUR"]),
  lines: z.array(
    z.object({ name: z.string(), qty: z.number(), total: z.number(), unit_price: z.number() }),
  ),
});

async function multilingual(seed: string) {
  const bytes = await archive("synthetic.parquet");
  const file = new Uint8Array(bytes).buffer;

  const rows = await parquetReadObjects({
    file,
    columns: ["id", "image_photo", "fields"],
    utf8: false,
  });

  const pool = rows.map((record) => {
    const row = syntheticRow.parse(record);
    const fields = syntheticFields.parse(JSON.parse(row.fields));

    const items = fields.lines.map((line) => ({
      name: line.name,
      // Single units only show a line total in the rendered image.
      quantity: line.qty === 1 ? null : String(line.qty),
      unitPrice: line.qty === 1 ? null : line.unit_price.toFixed(2),
      lineTotal: line.total.toFixed(2),
    }));

    return {
      key: row.id,
      bytes: row.image_photo.bytes,
      tags: ["items", "merchant", "generated", fields.locale.toLowerCase()],
      expected: {
        total: fields.total.toFixed(2),
        currency: fields.currency,
        titles: [fields.merchant],
        items,
      },
    };
  });

  return ["us", "uk", "fr", "de", "it"].flatMap((locale) =>
    pick(
      pool.filter((r) => r.tags.includes(locale)),
      10,
      seed,
    ),
  );
}

const loaders: Record<Source, (seed: string) => Promise<Entry[]>> = {
  cord,
  pt: portuguese,
  restaurant,
  multilingual,
};

export async function importData(name: z.infer<typeof collection>, seed: string) {
  const dir = join("private", name + "-" + seed);
  const images = join(dir, "images");
  await mkdir(images, { recursive: true, mode: 0o700 });
  const manifest: Sample[] = [];
  const files = [];
  const groups: Source[] = name === "all" ? ["cord", "pt", "restaurant", "multilingual"] : [name];

  for (const source of groups) {
    const entries = await loaders[source](seed);

    for (const entry of entries) {
      const id = source + "-" + sha(entry.key).slice(0, 12);
      const image = "images/" + id + ".jpg";
      await writeFile(join(dir, image), entry.bytes, { mode: 0o600 });
      files.push({ id, source, key: entry.key, sha256: sha(entry.bytes) });
      manifest.push({
        id,
        tags: [source, ...entry.tags],
        image,
        locale: "en",
        partyCurrency: "EUR",
        expected: entry.expected,
      });
    }

    process.stdout.write(source + " · " + entries.length + " cases\n");
  }

  const samples = datasetSchema.parse(
    pick(
      manifest.map((s) => ({ key: s.id, s })),
      manifest.length,
      seed,
    ).map((entry) => entry.s),
  );

  const provenance = {
    seed,
    sources,
    changes:
      "Deterministic subset, renamed images, normalized fields and decimal labels. CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · Apache 2.0 https://www.apache.org/licenses/LICENSE-2.0",
    files,
  };

  await writeFile(join(dir, "provenance.json"), JSON.stringify(provenance, null, 2), {
    mode: 0o600,
  });
  const path = join(dir, "manifest.json");
  await writeFile(path, JSON.stringify(samples, null, 2), { mode: 0o600 });
  process.stdout.write(path + "\n");
}
