# Receipt benchmark

Use this package to compare expense suggestions and evaluate full line-item extraction separately. The runner imports the PWA’s Gemma extraction, verification policy, receipt schema, currency checks and blank-draft suggestion logic. The candidate adapters live in this package. The app uses single-call extraction. The verified pipelines are comparison controls, and the compact adapter has its own prompt and currency rules.

Keep datasets, photos and OCR captures under `private/`. Save reports and experiment notes under `results/`. Both directories are ignored by Git. To repeat a comparison, use the same dataset seed, case selection, job count and locale. Record the Git revision and dataset digest from `run.json` with your local notes.

## Run offline

From the workspace root after `vp install`, try the eight [synthetic cases](fixtures/synthetic.json).

```sh
vp run benchmark --dataset all --compare
vp run benchmark --dataset travel --pipeline clairic-flash --out results/travel
vp run benchmark --compare --items
vp run benchmark:report
```

Offline runs render fixture text into JPEGs, simulate OCR geometry and supply scripted, deliberately imperfect model answers. This checks the runner and scoring. It provides **no evidence of model speed or quality**. The report omits latency and cost in this mode.

Paths are relative to this package. The default directories are `results/offline-suggestions`, `results/offline-items`, `results/live-suggestions` and `results/live-items`. A new run replaces existing reports. If the destination contains a private review, the runner refuses to reuse it. You can still rebuild that same run with `--report`. Use a fresh `--out` for each experiment. Open `report.html` locally and filter the scan table by pipeline, case, tag or issues. Read `summary.json` for aggregate metrics. Rebuild the HTML and summary from `run.json` with `vp run benchmark:report --out results/travel` without sending any requests.

## Import the public benchmark

```sh
vp run benchmark:import
vp run benchmark --dataset private/all-1/manifest.json --validate
vp run benchmark --dataset private/all-1/manifest.json --items --tag items --validate
```

The first command downloads about 577 MB under `private/cache/`, checks SHA-256 before parsing each archive and builds a local 300-case set under `private/all-1/`. Subsequent imports recheck cached bytes. `--seed` defaults to `1`. A fixed seed and source revision give the same cases and order, including for `--limit`. Reimporting replaces generated labels, so copy the manifest beside the original before manual review. The built-in `--dataset all` still means the eight offline examples.

To get a single source, use `vp run benchmark --import cord --seed pilot`. The output is `private/cord-pilot/manifest.json`. The other source names are `pt`, `restaurant` and `multilingual`. Filter a combined manifest with `--tag` and a source name.

| Source                                                                                                                         | Cases | What is scored                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------ | ----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CORD v2 test subset](https://github.com/Nextia-Intelligence/nextia-learning-labs/blob/main/C13/read-real-receipts/dataset.md) |   100 | Top-level item rows, including printed quantity text. No attempt to expand modifiers. Rupiah grouping is normalized. Five missing totals and two disputed subtotal labels are excluded from amount scoring. |
| [Portuguese invoices and receipts](https://zenodo.org/records/6371710)                                                         |   100 | Seller name and a printed total with two decimal places. This sample includes invoices.                                                                                                                     |
| [Restaurant photos](https://zenodo.org/records/13688441)                                                                       |    50 | One explicit total from a matching manual transcript. Ambiguous or missing total lines are skipped.                                                                                                         |
| [Synthetic Receipts OCR](https://huggingface.co/datasets/albertobarnabo/synthetic-receipts-ocr)                                |    50 | Ten photo-degraded images per locale from the first evaluation shard. Amount, currency, merchant and item labels. Single-unit lines omit unprinted quantity and unit price.                                 |

The generated `provenance.json` records source URLs, licenses, checksums, attribution, source IDs and transformations. Keep the credits with any exported data. CORD, Portuguese and restaurant annotations use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The original restaurant photos come from [ExpressExpense](https://expressexpense.com/blog/free-receipt-images-ocr-machine-learning-dataset/). The synthetic corpus uses [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

Only the 50 generated receipts have explicit currency labels. Score amount coverage across the 293 labeled amounts separately. A merchant match is a proxy for title quality. Review acceptable titles and currency evidence by hand for the intended market. All imported cases use a fixed English app locale and EUR party currency. Country of origin alone does not establish a printed currency. Inspect real images for names, tax IDs and payment information before any cloud use. Importing never sends images to a model.

## Measure locally

On macOS, run Apple Vision directly with no downloaded model or Cloudflare credentials. `vision` uses accurate recognition with language detection, and `vision-fast` uses fast recognition. Both disable language correction and pass normalized lines to the native candidate parser. Timing includes resizing to 1920 pixels, process startup, recognition and parsing. These are Mac timings with no phone deadline or verification.

```sh
vp run benchmark --local --pipeline vision --dataset private/all-1/manifest.json --limit 10 --out results/vision
vp run benchmark --local --pipeline vision-fast --dataset private/all-1/manifest.json --limit 10 --out results/fast
```

For `clairic-mlx`, start the [Clairic Flash 4-bit MLX runtime](https://huggingface.co/mlx-community/clairic-flash-4bit) in a separate terminal on Apple Silicon. The model requires its own Python code, about 6.2 GB of weights and additional memory for inference. Review the pinned runtime before running it. The following example uses `uv` and the Hugging Face CLI outside the repository.

```sh
hf download mlx-community/clairic-flash-4bit --revision ae97c5d2864c8982cf79eaf7cf2c2d27e46885f4 --local-dir clairic-flash-4bit
cd clairic-flash-4bit
uv venv --python 3.11
uv pip install -r requirements.txt
HF_HUB_OFFLINE=1 .venv/bin/python server.py --host 127.0.0.1 --port 8093 --batch-size 1 --max-length 8192
```

Use the same optional `CLAIRIC_API_KEY` environment variable in both terminals for an authenticated server. The runner checks the model on loopback and refuses redirects. Both MLX variants have a 180-second deadline. `clairic-mlx` uses the structured Flash schema. The suggestions-only `clairic-text` experiment requests the merchant and total as text so the parser can handle amounts like `42,47 EUR`. It requires an unambiguous printed currency marker alongside the amount and never reuses a rejected numeric result. Both run without verification. Local cost represents cloud API spend only. Compare local results separately from Workers AI and record the hardware and model revision with the run.

```sh
vp run benchmark --local --compare --dataset private/all-1/manifest.json --limit 10 --out results/local-pilot
vp run benchmark --local --pipeline clairic-mlx --items --dataset private/all-1/manifest.json --tag items --limit 1 --out results/local-items
```

`--local` never selects a cloud pipeline. To run against the original eight generated JPEGs with actual local inference, omit the dataset path. Use `--local --compare` for both Vision modes and both MLX variants, or choose one pipeline explicitly.

## Choose a pipeline

| Pipeline                    | Extraction                                                   | Verification         |
| --------------------------- | ------------------------------------------------------------ | -------------------- |
| `gemma+clef`                | Gemma reference with independent verification                | Clef                 |
| `gemma+clef-2`              | Same Gemma prompt                                            | Clef 2               |
| `clairic+clef-2`            | Clairic                                                      | Clef 2               |
| `clairic-flash+clef-2`      | Clairic Flash                                                | Clef 2               |
| `clairic-flash`             | Clairic Flash                                                | None                 |
| `clairic-flash-text`        | Merchant and printed total as text                           | None                 |
| `clairic-flash-text+clef-2` | Identical text prompt                                        | Clef 2 on candidates |
| `native+clef-2`             | Captured OCR and shared parser                               | Clef 2 on candidates |
| `native`                    | Captured OCR and shared parser                               | None                 |
| `ocr-flash`                 | Captured OCR rows as Flash text input                        | None                 |
| `ocr-flash+clef-2`          | Same text extraction with a paired pre-verification score    | Clef 2 on candidates |
| `hybrid+clef-2`             | Captured OCR, then Flash only if OCR has no usable candidate | Clef 2 on candidates |

`--compare` runs the standard compatible pipelines. Select the OCR text uploads and grouping experiment explicitly. Native variants need a capture on every selected case in live mode and only support expense suggestions. Repeat `--pipeline` to select several distinct alternatives. The cloud text variants use the local text prompt with the same four-second extraction deadline as structured Flash. They only support expense suggestions. The full extraction mode requests a structured list from Clairic and requires item labels for every case. The unverified variants measure the effect of skipping verification. No candidate falls back to Gemma.

Use `--pipeline gemma-grouping+clef-2` for a separate suggestions experiment. It adds separator guidance to the reference Gemma system prompt and keeps the response schema and Clef 2 questions unchanged. It is excluded from `--compare` so it does not change the standard call budget.

Clairic item prompts request printed price text. The adapter normalizes explicit decimal separators and optional currency markers, retaining precision for weighted unit prices. Ambiguous single thousands separators leave a price blank. It accepts the observed `clairic-27b` name only for Clairic. An invalid generated field can set the [aggregate truncation flag](https://developers.cloudflare.com/workers-ai/models/clairic-flash/). Check validity and completeness of each structured answer independently, and reject incomplete item lists.

## Compare vision models with Clef 2

Use these opt-in, suggestions-only pipelines to compare extraction with an identical verification policy. They are excluded from `--compare`. The control and all three challengers store a second score just before verification. Both scores use the same extraction. A failed extraction counts against both configurations. Final money offers are evaluated through the app’s blank expense draft.

| Pipeline                     | Workers AI model                                                                                          | Request                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `gemma+clef-2`               | [Gemma 4 26B](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)                    | Reference prompt and receipt schema                           |
| `qwen-3.8+clef-2`            | [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/)                          | Same chat request                                             |
| `deepseek-v4.1-flash+clef-2` | [DeepSeek V4.1 Flash 1214](https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1214/) | Same chat request                                             |
| `moondream-3.1+clef-2`       | [Moondream 3.1 9B A2B](https://developers.cloudflare.com/workers-ai/models/moondream3.1-9B-A2B/)          | Image query with a shorter JSON prompt and reasoning disabled |

Moondream has no chat schema parameter. The adapter parses its nested answer, accepts a numeric major-unit total, maps supported currency markers, derives the evidence source, limits titles to three and validates the resulting receipt. Malformed results count as failures. The model and prompt both change in this comparison. The first three models receive identical image bytes, title instructions, schema, sampling settings and thinking flag.

After importing the data, validate this plan. Remove `--validate` only for an approved cloud run of up to 2,400 calls. Use lower concurrency when testing a single-client workload. The stored report separates the public sources and includes a diagnostic subset where every pipeline completed. This subset can exclude difficult receipts and should never replace the all-attempt score.

```sh
vp run benchmark --live --dataset private/all-1/manifest.json --pipeline gemma+clef-2 --pipeline qwen-3.8+clef-2 --pipeline deepseek-v4.1-flash+clef-2 --pipeline moondream-3.1+clef-2 --jobs 12 --max-calls 2400 --out results/vision-models --validate
vp run benchmark --overview results/vision-models --out results/vision-comparison
```

Use `--pipeline moondream-iso+clef-2` to test an explicit three-letter currency instruction on a separate selection. This changes only the question. When schema validation fails, the runner records only the first offending field if it matches an allowlist. It omits arbitrary provider keys and values.

For a separate Gemma prompt experiment, use `--pipeline gemma-compact+clef-2`. This asks for a printed amount, currency, evidence, merchant and one category title. It drops translated alternatives and meal timing guidance. Code parses punctuation before verification and allows grouped integers such as `16.000` only with a supported IDR prediction. The currency and amount still need to pass Clef 2. Compare the same IDs and rounds with the control. To sample the first 15 cases per source, use `--tag SOURCE --limit 15` for each of `cord`, `pt`, `restaurant` and `multilingual` with separate output directories.

## Run compact Gemma without verification

Use `--pipeline gemma-compact` for one image request per receipt. This opt-in experiment reuses the compact prompt, skips Clef and never sends OCR text. With the original manifest it compares two policies. A manifest with local OCR on every case adds two more. The rows share the same model response, so count calls once.

1. `gemma-compact` uses the compact parser and editor checks. A supported currency with contextual evidence can qualify. The parser accepts decimal commas and periods, grouped prices with explicit decimals, and integers grouped with periods or commas for IDR. It leaves ambiguous single three-digit groups blank for other currencies.
2. `gemma-compact-marker` also requires a matching explicit code or recognized marker from Gemma, including Rp for IDR. It rejects zero and excess nonzero fractional digits for the currency. This checks internal consistency only.
3. `gemma-compact-ocr-amount` checks currency precision and looks for the same positive amount in local OCR. It accepts equivalent decimal formatting and rejects conflicting recognized currency markers next to matches. Contextual currency remains possible.
4. `gemma-compact-ocr-both` additionally requires a matching currency marker next to the number in OCR. All three filters preserve titles when withholding money.

For the comparison on macOS, capture accurate Vision first. Replace the captured manifest with `private/all-1/manifest.json` to skip OCR. Validate before removing `--validate` for an approved live run.

```sh
vp run benchmark --capture-vision accurate --dataset private/all-1/manifest.json --out private/compact-vision
vp run benchmark --live --dataset private/compact-vision/manifest.json --pipeline gemma-compact --jobs 12 --max-calls 300 --out results/compact --validate
vp run benchmark --overview results/compact --out results/compact
```

OCR variants estimate serial latency by adding the recorded recognition time to the shared scan time. Missing OCR text withholds money. The overview separately counts labeled totals found anywhere in OCR, allowing thousands grouping for this diagnostic. This measures transcription and parsing together. A matching price alone cannot identify the final bill. The label comparison happens after scoring and cannot affect suggestions. Delete the private capture after use. The sanitized run supports rebuilding both reports.

## Combine native OCR with Flash

The two OCR text experiments send the entire recognized text to [Clairic Flash](https://developers.cloudflare.com/workers-ai/models/clairic-flash/) as newline-separated rows. Each row orders fragments from left to right. Flash sees no image, labels, party currency or locale. The optional [Clef 2](https://developers.cloudflare.com/workers-ai/models/clef-2/) step sends the prepared image and candidates for verification. Both steps can expose personal information. Neither pipeline falls back to another extractor.

On macOS, collect the two Vision modes locally. Use fresh output directories under `private/`. The resulting manifests contain **raw OCR text**. Delete them after evaluation. Each capture records the prepared image hash, recognition time including process startup and any recognition error. A changed image stops replay before inference. Phone captures can also be supplied as described below.

```sh
vp run benchmark --capture-vision fast --dataset private/all-1/manifest.json --out private/fast
vp run benchmark --capture-vision accurate --dataset private/all-1/manifest.json --out private/accurate
vp run benchmark --live --dataset private/fast/manifest.json --pipeline ocr-flash --jobs 3 --max-calls 300 --out results/fast-flash --validate
vp run benchmark --live --dataset private/accurate/manifest.json --pipeline ocr-flash+clef-2 --jobs 3 --max-calls 600 --out results/accurate-flash --validate
```

Remove `--validate` on the last two commands only for approved cloud runs. Generate the paired comparison with `vp run benchmark --overview results/fast-flash --overview results/accurate-flash --out results/ocr-comparison`. Use a single device or Vision mode per manifest. Replay adds the captured OCR duration to elapsed REST and processing time. A two-second OCR deadline or empty reading skips Flash. Flash gets four seconds.

The raw amount score requires an exact number in the OCR text and unambiguous decimal parsing. This diagnostic ignores currency. The offer score also requires an adjacent supported currency marker. Reports contain outcomes only. The verified run includes a before-Clef score for the same extraction, including failed attempts. It shares the Flash call, so use the run's request count for billing.

## Prepare a private dataset

Use only images approved for the planned evaluation. Keep personal photos, manifests and OCR captures under the ignored `private/` directory. Use opaque IDs and generic tags because both appear in reports. Store a JSON array in `private/receipts.json`. Image paths resolve relative to the manifest. Each case takes either a JPEG, PNG or WebP up to 8 MiB or synthetic `lines`.

```json
[
  {
    "id": "case-001",
    "tags": ["travel", "es"],
    "locale": "es",
    "partyCurrency": "USD",
    "image": "case-001.jpg",
    "expected": {
      "total": "3.60",
      "currency": "EUR",
      "titles": ["Cafe Mirador", "Cafe"],
      "items": [{ "name": "Cafe", "quantity": "2", "unitPrice": "1.80", "lineTotal": "3.60" }]
    },
    "ocr": {
      "platform": "ios",
      "ms": 184,
      "lines": [
        { "text": "Cafe Mirador", "x": 0.1, "y": 0.1, "height": 0.03 },
        { "text": "Cafe  2 x 1,80  3,60", "x": 0.1, "y": 0.3, "height": 0.03 },
        { "text": "TOTAL 3,60 EUR", "x": 0.1, "y": 0.6, "height": 0.03 }
      ]
    }
  }
]
```

Use decimal strings in major units. Omit a field to leave it ungraded. Provide at least a total or an item list. Set a field to `null` when the expected behavior is to abstain. Use `titles: []` for a negative example and omit `titles` for unlabeled cases. Omit `items` if testing only suggestions. Omit `ocr` for cloud-only comparisons.

For native replay, capture Apple Vision or Android ML Kit lines on the same image and record elapsed recognition time in milliseconds. Use `ios` or `android`, normalized left edge, vertical center and height with a top-left origin. Capture time excludes the shared parser. A two-second deadline applies. Repeating a replay reuses the recorded duration. Keep separate manifests for each device and collect fresh observations for real device timing.

Validate all selected images and labels locally before sending anything.

```sh
vp run benchmark --dataset private/receipts.json --validate
vp run benchmark --dataset private/receipts.json --pipeline native --live --out results/device
```

The second command replays native captures locally without credentials or network calls.

## Run cloud inference

**Live cloud runs can send recognized text, prepared images and candidate values to Cloudflare and can incur charges.** Set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the environment for the [Workers AI REST API](https://developers.cloudflare.com/workers-ai/get-started/rest-api/). First run a small tag or a single pipeline. Each scan makes up to two model calls.

```sh
vp run benchmark --live --dataset private/receipts.json --tag travel --pipeline clairic-flash+clef-2 --out results/pilot
vp run benchmark --live --dataset private/receipts.json --compare --repeat 3 --out results/suggestions
vp run benchmark --live --dataset private/receipts.json --compare --items --out results/items
```

The runner validates images before inference and rotates pipeline order. It defaults to one case at a time. Use `--jobs 1..12` for concurrent cases in live mode. Each case still runs its pipelines in sequence. Report concurrency with latency because contention and rate limits can affect timings. Use `--max-calls N` to reject a run whose maximum would exceed the request budget. Each live invocation has its own cap. The runner records sanitized rows as they finish in `scans.jsonl` and makes no automatic retries. Each case uses the same oriented JPEG for local capture and image inference. The manifest and prepared images contribute to the SHA-256 digest. The run records the Git revision, rate card, scan outcomes, times and cost. It excludes photos, raw OCR lines, provider responses, expected values and predictions. It includes label availability and item counts. Use `--review` only for local inspection of sensitive predictions and labels in `private-review.json`. Do not share that file. Scan failures produce a report and a nonzero exit code. Check the stage and status in the details table.

## Reproduce the public comparison

After importing the data, validate each selection with the commands below. These checks make no inference requests. Remove `--validate` to run a selection only after approving that dataset for cloud processing. Public photos may contain personal data. The 250 public photos and invoices allow up to 3,900 calls. The generated images allow another 1,050. An empty extraction can skip verification.

```sh
vp run benchmark --live --dataset private/all-1/manifest.json --compare --exclude-tag generated --jobs 12 --max-calls 3000 --out results/real --validate
vp run benchmark --live --dataset private/all-1/manifest.json --compare --tag cord --items --jobs 10 --max-calls 900 --out results/real-items --validate
vp run benchmark --live --dataset private/all-1/manifest.json --compare --tag multilingual --jobs 5 --max-calls 600 --out results/generated --validate
vp run benchmark --live --dataset private/all-1/manifest.json --compare --tag multilingual --items --jobs 7 --max-calls 450 --out results/generated-items --validate
```

Create a combined HTML and JSON overview from completed reports. Add measured Vision directories with further `--overview` flags. Use the same input manifest and seed throughout. The overview checks matching IDs and rounds within each source and task. Keep diagnostic reruns in a separate overview.

```sh
vp run benchmark --overview results/real --overview results/real-items --overview results/generated --overview results/generated-items --out results/comparison
```

The overview separates the three public sources from generated data. The two-second columns count correct and incorrect amounts delivered within that window. The call count includes attempts that timed out or failed. A row’s `knownUsd` adds prices only for responses with usable token counts. It can omit billable work and cannot establish the final invoice.

## Interpret the results

- **Money** requires both the correct decimal amount and effective currency. Suggestions use the editor’s initial blank draft. Full extraction scores returned fields directly. Precision divides correct offers by all offers. Pair coverage and correct coverage divide offers and correct offers respectively by scans labeled for both fields, including failures. Check wrong offers on negative cases separately.
- **Titles** compare the first suggestion to human-approved alternatives after trimming, Unicode normalization and case folding. Match uses offered titles on labeled positive cases. Coverage uses successful labeled positive cases. Review unmatched titles by hand. An unmatched title may still be useful.
- **Items** use micro F1 across exact rows, ignoring order, counting duplicates and normalizing trailing decimal zeros. Quantity text and units must match. Failed scans contribute missing expected lines.
- **Latency** uses nearest-rank p50, p90 and p95 across attempts, including errors. Stage medians include only stages that ran. Times include REST transport, model work, parsing and replayed OCR time. They exclude JPEG preparation, UI rendering and the app’s Worker route. Check the selected pipeline on real devices before shipping.
- **Cost** uses reported token usage and the [rate card](src/transport.ts) in USD per million input and output tokens. Missing usage or a failed scan leaves the aggregate estimate unavailable. Check current prices for [Gemma](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/), [Clef](https://developers.cloudflare.com/workers-ai/models/clef/), [Clef 2](https://developers.cloudflare.com/workers-ai/models/clef-2/), [Clairic](https://developers.cloudflare.com/workers-ai/models/clairic/) and [Flash](https://developers.cloudflare.com/workers-ai/models/clairic-flash/) before a large run.

For a decision, start with 100–200 independently labeled receipts across devices, currencies, languages, glare, long bills, tips, discounts, partial payments and non-receipts. Reserve a held-out set. Compare wrong offers and correct coverage before choosing the fastest acceptable pipeline. Repeat runs measure timing variability on the same cases. Count unique receipts when judging accuracy.
