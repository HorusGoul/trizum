import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, mkdir, writeFile, appendFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { z } from "zod";
import { dataset, prepare } from "./dataset";
import { DatasetError } from "./sources";
import { localPipeline, captureVision } from "./local";
import { pipelineSchema, scan } from "./run";
import { simulation } from "./simulation";
import { cloudflare, rates } from "./transport";
import { render, runSchema, pairedRows, summary, type Run } from "./report";
import { comparisons, forEachCase, maxRequests, supportsItems, needsCapture } from "./matrix";
import type { Row } from "./score";

const help = `vp run benchmark [--compare | --pipeline NAME] [--dataset all|TAG|FILE.json] [--tag TAG] [--exclude-tag TAG]
  [--items] [--repeat 1..100] [--out DIR] [--live | --local] [--limit N] [--jobs 1..12] [--max-calls N] [--review] [--validate]
vp run benchmark --capture-vision accurate|fast --dataset FILE.json --out private/DIR
vp run benchmark:report [--out DIR]
vp run benchmark --overview DIR [--overview DIR] --out DIR
vp run benchmark:import [--seed 1]  (downloads four public datasets)
vp run benchmark --import all|cord|pt|restaurant|multilingual

Pipelines: ${pipelineSchema.options.join(", ")}
Local pipelines: ${localPipeline.options.join(", ")}
Offline by default. --live sends OCR text or prepared images to Workers AI and can incur charges.
--review writes private predictions and labels locally. All paths are package-relative.
`;

class OptionError extends Error {}

function revision() {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    const changes = execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });

    return changes ? head + "-dirty" : head;
  } catch {
    return "unknown";
  }
}

async function save(path: string, data: string) {
  await writeFile(path, data, { mode: 0o600 });
}

async function main() {
  const { values } = parseArgs({
    options: {
      import: { type: "string" },
      seed: { type: "string", default: "1" },
      jobs: { type: "string", default: "1" },
      "max-calls": { type: "string" },
      limit: { type: "string" },
      "capture-vision": { type: "string" },
      local: { type: "boolean" },
      live: { type: "boolean" },
      items: { type: "boolean" },
      help: { type: "boolean" },
      compare: { type: "boolean" },
      repeat: { type: "string", default: "1" },
      pipeline: { type: "string", multiple: true },
      dataset: { type: "string", default: "synthetic" },
      "exclude-tag": { type: "string" },
      tag: { type: "string" },
      out: { type: "string" },
      overview: { type: "string", multiple: true },
      report: { type: "boolean" },
      review: { type: "boolean" },
      validate: { type: "boolean" },
    },
  });

  if (values.help) {
    process.stdout.write(help);

    return;
  }

  if (values.import) {
    const { collection, importData } = await import("./import");
    await importData(
      collection.parse(values.import),
      z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,32}$/)
        .parse(values.seed),
    );

    return;
  }

  const local = Boolean(values.local);

  if (local && values.live) throw new OptionError("Choose either --local or --live.");
  const measured = local || Boolean(values.live);
  const items = Boolean(values.items);
  const jobs = z.coerce.number().int().min(1).max(12).parse(values.jobs);

  if (jobs > 1 && !values.live) throw new OptionError("Parallel scans require --live.");

  const output = resolve(
    values.out ??
      `results/${local ? "local" : measured ? "live" : "offline"}-${items ? "items" : "suggestions"}`,
  );

  const json = join(output, "run.json");
  const html = join(output, "report.html");
  const reviewPath = join(output, "private-review.json");

  if ((values.overview || (!values.report && !values.validate)) && existsSync(reviewPath))
    throw new OptionError(
      "This directory contains a private review. Choose a fresh --out directory.",
    );

  if (values.overview) {
    if (!values.out || values.live || values.local || values.report)
      throw new OptionError("Choose --overview inputs and --out only.");
    const { breakdown, overview } = await import("./overview");

    const runs = await Promise.all(
      values.overview.map(async (dir) =>
        runSchema.parse(JSON.parse(await readFile(join(dir, "run.json"), "utf8"))),
      ),
    );

    const sections = breakdown(runs);
    await mkdir(output, { recursive: true, mode: 0o700 });
    await save(join(output, "overview.json"), JSON.stringify(sections, null, 2));
    await save(join(output, "overview.html"), overview(sections));
    process.stdout.write(join(output, "overview.html") + "\n");

    return;
  }

  if (values.report) {
    const saved = runSchema.parse(JSON.parse(await readFile(json, "utf8")));
    await save(
      join(output, "summary.json"),
      JSON.stringify(summary(pairedRows(saved.rows)), null, 2),
    );
    await save(html, render(saved));
    process.stdout.write(html + "\n");

    return;
  }

  const fixture = !values.dataset.endsWith(".json");

  if (values.pipeline && values.compare)
    throw new OptionError("Choose either --compare or --pipeline.");

  const capture =
    values["capture-vision"] === undefined
      ? undefined
      : z.enum(["accurate", "fast"]).parse(values["capture-vision"]);

  if (
    capture &&
    (process.platform !== "darwin" ||
      !values.out ||
      !output.startsWith(resolve("private") + "/") ||
      measured ||
      values.validate ||
      values.items ||
      values.compare ||
      values.pipeline)
  )
    throw new OptionError(
      "Use --capture-vision on macOS with a separate --out private/DIR and no inference flags.",
    );

  if (!fixture && !measured && !values.validate && !capture)
    throw new OptionError("Use --validate, --local or --live with a dataset file.");

  if (measured && !values.pipeline && !values.compare && !values.validate)
    throw new OptionError("Choose --pipeline or --compare for measured inference.");

  const manifest = resolve(fixture ? "fixtures/synthetic.json" : values.dataset);
  const { samples, digest: manifestDigest } = await dataset(manifest);

  const tag =
    values.tag ??
    (fixture && !["all", "synthetic"].includes(values.dataset) ? values.dataset : undefined);

  const limit = z.coerce.number().int().positive().optional().parse(values.limit);

  const selected = samples
    .filter(
      (sample) =>
        (!tag || sample.tags.includes(tag)) && !sample.tags.includes(values["exclude-tag"] ?? ""),
    )
    .slice(0, limit);

  if (!selected.length) throw new OptionError("No matching cases.");
  const repeat = z.coerce.number().int().min(1).max(100).parse(values.repeat);
  const canUseNative = !items && ((fixture && !measured) || selected.every((s) => s.ocr));

  if (values.pipeline && new Set(values.pipeline).size !== values.pipeline.length)
    throw new OptionError("Choose distinct pipelines.");

  const pipelines = local
    ? values.pipeline
      ? values.pipeline.map((p) => localPipeline.parse(p))
      : localPipeline.options.filter((p) => !items || p === "clairic-mlx")
    : values.pipeline
      ? values.pipeline.map((p) => pipelineSchema.parse(p))
      : comparisons(items, canUseNative);

  if (
    items &&
    values.pipeline &&
    !local &&
    values.pipeline.some((p) => !supportsItems(pipelineSchema.parse(p)))
  )
    throw new OptionError("Choose an item extraction pipeline.");

  if (items && pipelines.some((p) => p === "clairic-text"))
    throw new OptionError("Clairic text only supports suggestions.");

  if (items && pipelines.some((p) => p.startsWith("vision")))
    throw new OptionError("Vision only supports suggestions.");

  if (process.platform !== "darwin" && pipelines.some((p) => p.startsWith("vision")))
    throw new OptionError("Vision requires macOS.");

  if (
    values.live &&
    pipelines.some((p) => p === "gemma-compact") &&
    !canUseNative &&
    selected.some((s) => s.ocr)
  )
    throw new OptionError("Use OCR captures for every compact case or none.");

  if (!canUseNative && pipelines.some(needsCapture))
    throw new OptionError(
      "Native pipelines need OCR captures for every case and support suggestions only.",
    );

  if (items && selected.some((s) => !s.expected.items))
    throw new OptionError("Each case needs item labels for --items.");

  if (capture) {
    const target = join(output, "manifest.json");

    if (target === manifest) throw new OptionError("Choose a separate output directory.");
    await captureVision(selected, manifest, target, capture);
    process.stdout.write(target + "\n");

    return;
  }

  // Verify every file before incurring inference charges, without caching a corpus of images in memory.
  const hash = createHash("sha256").update(manifestDigest);
  const fingerprints = new Map<string, string>();

  for (const sample of selected) {
    const image = await prepare(sample, manifest);
    const fingerprint = createHash("sha256").update(image).digest("hex");

    if (sample.ocr?.imageDigest && sample.ocr.imageDigest !== fingerprint)
      throw new OptionError("OCR capture does not match prepared image.");
    hash.update(sample.id).update(fingerprint);
    fingerprints.set(sample.id, fingerprint);
  }

  const digest = hash.digest("hex");

  const cloudPipelines = values.live ? pipelines.map((p) => pipelineSchema.parse(p)) : [];
  const maximum = maxRequests(cloudPipelines, selected.length * repeat);

  const ceiling =
    z.coerce.number().int().nonnegative().optional().parse(values["max-calls"]) ?? maximum;

  if (maximum > ceiling)
    throw new OptionError("Planned maximum of " + maximum + " calls exceeds --max-calls.");

  if (values.live)
    process.stdout.write(
      "At most " + maximum + " Cloudflare calls · " + jobs + " concurrent cases\n",
    );

  if (values.validate) {
    process.stdout.write(`Validated ${selected.length} cases · SHA-256 ${digest}\n`);

    return;
  }

  const needsCloud = values.live && pipelines.some((p) => p !== "native");

  if (needsCloud && (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN))
    throw new OptionError(
      "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN for measured inference.",
    );

  if (pipelines.some((p) => p === "clairic-mlx" || p === "clairic-text")) {
    const response = await fetch("http://127.0.0.1:8093/health", {
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);

    if (
      !response?.ok ||
      !z
        .object({ status: z.literal("ok"), model: z.literal("clairic-flash") })
        .safeParse(await response.json()).success
    )
      throw new OptionError("Start the Clairic Flash MLX server on 127.0.0.1:8093.");
  }

  const rest = needsCloud
    ? cloudflare(process.env.CLOUDFLARE_ACCOUNT_ID ?? "", process.env.CLOUDFLARE_API_TOKEN ?? "")
    : null;

  let requests = 0;

  const limited: typeof rest =
    rest &&
    ((model, input, signal) => {
      if (requests >= ceiling) throw new OptionError("Cloudflare call limit reached.");
      requests++;

      return rest(model, input, signal);
    });

  const rows: Row[] = [];
  const review: unknown[] = [];
  const created = new Date().toISOString();
  await mkdir(output, { recursive: true, mode: 0o700 });
  process.stdout.write(
    `${local ? "Local" : measured ? "Live" : "Offline simulation"} · ${selected.length} cases · ${pipelines.length} pipelines · ${repeat} rounds\n`,
  );

  const journal = join(output, "scans.jsonl");

  if (needsCloud) await save(journal, "");
  const revisionAtStart = revision();

  for (let round = 1; round <= repeat; round++) {
    await forEachCase(selected, jobs, async (sample, index) => {
      const image = await prepare(sample, manifest);

      if (createHash("sha256").update(image).digest("hex") !== fingerprints.get(sample.id))
        throw new OptionError("Input image changed during evaluation.");

      const transport = measured
        ? (limited ??
          (async () => {
            throw new Error("Unexpected inference");
          }))
        : simulation(sample.id, items);

      // Rotate the starting pipeline to spread warmup and time-of-day effects.
      const offset = (index + round - 1) % pipelines.length;

      for (const pipeline of [...pipelines.slice(offset), ...pipelines.slice(0, offset)]) {
        const { row, receipt } = await scan({
          sample,
          image,
          pipeline,
          round,
          live: measured,
          items,
          transport,
        });

        rows.push(row);

        if (needsCloud) {
          await appendFile(journal, JSON.stringify(row) + "\n");

          if (rows.length % 25 === 0)
            process.stdout.write(rows.length + " scans · " + requests + " calls\n");
        }

        if (values.review)
          review.push({ id: sample.id, pipeline, round, expected: sample.expected, receipt });
      }
    });
  }

  const run: Run = {
    version: 1,
    created,
    revision: revisionAtStart,
    jobs,
    requests,
    digest,
    live: measured,
    local,
    items,
    rates,
    rows,
  };

  await save(json, JSON.stringify(run, null, 2));
  await save(join(output, "summary.json"), JSON.stringify(summary(pairedRows(rows)), null, 2));
  await save(html, render(run));

  if (values.review) await save(reviewPath, JSON.stringify(review, null, 2));
  const errors = rows.filter((row) => row.status !== "ok").length;
  process.stdout.write(`${rows.length} scans · ${errors} errors\n${html}\n`);

  if (errors) process.exitCode = 1;
}

main().catch((error) => {
  if (error instanceof OptionError || error instanceof DatasetError)
    process.stderr.write(error.message + "\n");

  if (error instanceof z.ZodError)
    process.stderr.write("Invalid input at " + error.issues[0]?.path.join(".") + "\n");
  process.stderr.write(
    "Benchmark could not run. Check the manifest, credentials, capture coverage and options.\n" +
      help,
  );
  process.exitCode = 1;
});
