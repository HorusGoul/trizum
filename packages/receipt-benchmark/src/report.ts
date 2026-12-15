import { z } from "zod";
import { rowSchema, summarize, type Row } from "./score";

export const runSchema = z.object({
  version: z.literal(1),
  jobs: z.number().optional(),
  requests: z.number().optional(),
  rates: z.record(z.string(), z.tuple([z.number(), z.number()])),
  created: z.string(),
  revision: z.string(),
  digest: z.string(),
  live: z.boolean(),
  local: z.boolean().optional(),
  items: z.boolean(),
  rows: z.array(rowSchema).min(1),
});

export type Run = z.infer<typeof runSchema>;

export function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export const pct = (value: number | null) =>
  value === null ? "—" : (value * 100).toFixed(1) + "%";

export const ms = (value: number | null) => (value === null ? "—" : Math.round(value) + " ms");
const dollars = (value: number | null) => (value === null ? "—" : "$" + value.toFixed(6));

// Paired estimate from the same extractor response. Keep extraction failures in
// both denominators even when there was no candidate to verify.
export function pairedRows(rows: Row[]) {
  // Older runs have no pre-verification scores. Never present their final
  // offers as the output of the extractor alone.
  const paired = new Set(rows.flatMap((r) => (r.beforeClef !== undefined ? [r.pipeline] : [])));

  return rows.flatMap((row) => {
    if (row.pipeline === "gemma-compact") {
      const entries = [
        row,
        { ...row, pipeline: "gemma-compact-marker", score: row.markerScore ?? null },
      ];

      if (row.compactOcrMs !== undefined) {
        for (const key of ["amount", "both"] as const) {
          entries.push({
            ...row,
            pipeline: "gemma-compact-ocr-" + key,
            ocrMs: row.compactOcrMs,
            ms: row.ms === null ? null : row.ms + row.compactOcrMs,
            score: row.printedScores?.[key] ?? null,
          });
        }
      }

      return entries;
    }

    if (!paired.has(row.pipeline)) return [row];
    const pipeline = row.pipeline.replace("+clef-2", "-before-clef");
    const prior = row.beforeClef;

    const before: Row = prior
      ? {
          ...row,
          ...prior,
          knownUsd: prior.knownUsd,
          stage: "extraction",
          status: "ok",
          failure: undefined,
          ms: row.extraction,
          verification: null,
          calls: row.calls?.slice(0, 1),
          pipeline,
        }
      : { ...row, pipeline };

    return [row, before];
  });
}

export function summary(rows: Row[]) {
  const results = new Map<string, Row[]>();

  for (const row of rows) {
    const group = results.get(row.pipeline) ?? [];
    group.push(row);
    results.set(row.pipeline, group);
  }

  return Array.from(results, ([pipeline, entries]) => ({ pipeline, ...summarize(entries) }));
}

export function table(headers: string[], body: string) {
  return `<div class="scroll"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function cells(values: (string | number)[]) {
  return values.map((v) => `<td>${v}</td>`).join("");
}

export function render(run: Run) {
  const expanded = pairedRows(run.rows);
  const stats = summary(expanded);
  const title = run.items ? "Full receipt extraction" : "Expense suggestions";
  const count = new Set(run.rows.map((row) => row.id)).size;
  const max = Math.max(1, ...stats.map((s) => s.p95 ?? 0));

  const accuracy = stats
    .map((s) => {
      const bar = `<div class="bar"><i style="width:${(100 * s.money.correct) / Math.max(s.money.labeled, 1)}%"></i><b style="width:${(100 * s.money.wrong) / Math.max(s.money.labeled, 1)}%"></b></div>`;

      return `<tr>${cells([escape(s.pipeline), bar, s.scans, s.money.labeled, s.money.correct, s.money.wrong, s.errors, pct(s.money.precision), pct(s.money.coverage), s.total.labeled, s.total.correct, s.total.wrong, pct(s.total.precision), pct(s.total.coverage), pct(s.currency.precision), pct(s.titleMatch), pct(s.titleCoverage), s.unexpectedTitles, pct(s.fallbackRate), ...(run.items ? [pct(s.itemF1)] : [])])}</tr>`;
    })
    .join("");

  const performance = stats
    .map(
      (s) =>
        `<tr>${cells([escape(s.pipeline), `<div class="range"><i style="width:${(100 * (s.p95 ?? 0)) / max}%"></i><b style="width:${(100 * (s.p50 ?? 0)) / max}%"></b></div>`, ms(s.p50), ms(s.p90), ms(s.p95), ms(s.extraction), ms(s.ocrMs), ms(s.flashMs), ms(s.verification), s.timeouts, s.calls ?? "—", dollars(s.perThousand), dollars(s.perCorrect)])}</tr>`,
    )
    .join("");

  const details = expanded
    .map((row) => {
      const s = row.score;

      const issue =
        !s ||
        [s.total, s.currency, s.money].some((v) => v === "wrong" || v === "miss") ||
        ["unexpected", "review", "missing"].includes(s.title) ||
        (s.lines && (s.lines.expected !== s.lines.matched || s.lines.actual !== s.lines.matched));

      return `<tr data-issue="${issue ? 1 : 0}" data-pipeline="${escape(row.pipeline)}">${cells([escape(row.id), escape(row.pipeline), row.round, escape(row.source), s?.money ?? escape(row.failure ?? row.status) + (row.invalidField ? " · " + row.invalidField : "") + " · " + row.stage, s?.total ?? "—", s?.currency ?? "—", s?.title ?? "—", ...(run.items ? [s?.lines ? `${s.lines.matched} / ${s.lines.actual} / ${s.lines.expected}` : "—"] : []), ms(row.ms), escape(row.tags.join(", "))])}</tr>`;
    })
    .join("");

  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>${title} · trizum</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:clamp(16px,4vw,60px);max-width:1450px;background:#f7f8f6;color:#152e32;font:14px/1.5 system-ui}h1{font-size:clamp(26px,4vw,42px);letter-spacing:-.04em;margin:8px 0}h2{font-size:20px;letter-spacing:-.02em;margin:32px 0 6px}p,footer{color:#536569;margin:4px 0 16px}.label{letter-spacing:.14em;font-size:12px;font-weight:700;color:#006956}.note{background:#ffefcf;padding:12px 16px;border-radius:10px;color:#76420c;margin-top:18px}.scroll{overflow:auto;background:white;border-radius:12px}table{border-collapse:collapse;font-variant-numeric:tabular-nums;width:100%;font-size:13px}th,td{text-align:right;padding:12px;white-space:nowrap;border-bottom:1px solid #e8edea}th{font-size:12px;color:#546765;background:#eef2f0}td:first-child,th:first-child{text-align:left;position:sticky;left:0;background:#f1f5f2;font-weight:600}tr:hover td{background:#e8f4ee}tr[data-issue="1"] td:first-child{box-shadow:inset 3px 0 #d58047}.bar,.range{display:flex;width:110px;height:10px;border-radius:3px;overflow:hidden;background:#e8edea;position:relative}.bar i{background:#00836a}.bar b{background:#ce513e}.range i,.range b{position:absolute;height:100%;background:#afd3ee}.range b{background:#2666a5}.controls{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:15px 0}input,select{font:inherit;padding:8px;border:1px solid #c5d0cf;border-radius:6px;max-width:100%}footer{margin-top:24px;font-size:12px;overflow-wrap:anywhere}
</style><main><div class="label">TRIZUM &nbsp; / &nbsp; RECEIPT BENCHMARK</div><h1>${title}</h1>
<p>${count} cases · ${run.rows.length} scans · ${stats.length} configurations · ${escape(run.created)}${run.live && !run.local && run.jobs ? " · " + run.jobs + " concurrent cases · " + run.requests + " calls" : ""}</p>
${run.local ? "<div class=note>Local measurements · Mac Vision includes process startup. MLX uses local inference. No cloud API calls.</div>" : run.live ? "" : '<div class="note"><strong>Offline simulation</strong> · Scripted responses test the scoring logic. Accuracy values are illustrative. No model latency or cost was measured.</div>'}
${
  stats.some((s) => s.rawTotal)
    ? `<h2>OCR and Flash</h2><p>These are exact numeric matches before checking currency. Only offers passing the currency check count below.</p>${table(
        ["Pipeline", "Right before currency", "Wrong before currency"],
        stats
          .filter((s) => s.rawTotal)
          .map(
            (s) =>
              "<tr>" +
              cells([escape(s.pipeline), s.rawTotal?.correct ?? 0, s.rawTotal?.wrong ?? 0]) +
              "</tr>",
          )
          .join(""),
      )}`
    : ""
}
${expanded.length > run.rows.length ? "<p>Paired scores reuse one extraction. Compact OCR estimates add local recognition time in sequence. The call counts and costs overlap. Use the run total for billing.</p>" : ""}
<h2>Amount and currency</h2><p>Each bar shows correct pairs in green, incorrect offers in red and remaining scans in grey. Precision uses offers as the denominator. Coverage uses only cases labeled for that metric. Unrated fields are excluded. The currency column shows field precision.</p>
${table(["Pipeline", "Outcomes", "Scans", "Pairs labeled", "Correct", "Wrong", "Errors", "Precision", "Coverage", "Amounts labeled", "Right amounts", "Wrong amounts", "Amount precision", "Amount coverage", "Currency", "Title match", "Title coverage", "False titles", "Fallback", ...(run.items ? ["Item F1"] : [])], accuracy)}
${run.live ? `<h2>Latency and estimated cost</h2><p>Dark bars show p50, light bars show p95. Stage times are medians when the stage ran. Timing excludes shared image preparation and editor rendering. Missing usage makes cost unavailable.</p>${table(["Pipeline", "Time", "p50", "p90", "p95", "Extract", "OCR", "Flash + parse", "Verify", "Timeouts", "Calls", "USD / 1k", "USD / correct"], performance)}` : ""}
<h2>Scan details</h2><div class="controls"><select id="pipeline" aria-label="Pipeline"><option value="">All pipelines</option>${stats.map((s) => `<option>${escape(s.pipeline)}</option>`).join("")}</select><input id="query" type="search" aria-label="Filter scans" placeholder="Find a case or tag"><label><input id="issues" type="checkbox"> Only issues</label><span id="matches"></span></div>
${table(["Case", "Pipeline", "Run", "Source", "Pair", "Amount", "Currency", "Title", ...(run.items ? ["Matched / found / labeled"] : []), "Time", "Tags"], details)}
<footer>Revision ${escape(run.revision)} · SHA-256 ${escape(run.digest)}<br>Title match compares the first offered title with an approved list. Review unmatched titles manually. A dash means no data.</footer></main>
<script>
const byId=id=>document.getElementById(id);
function filterRows(){
let count=0;
for(const row of document.querySelectorAll("tr[data-issue]")){
row.hidden=(byId("issues").checked&&row.dataset.issue==="0")||(byId("pipeline").value&&row.dataset.pipeline!==byId("pipeline").value)||!row.textContent.toLowerCase().includes(byId("query").value.toLowerCase());
if(!row.hidden) count++;
}
byId("matches").textContent=count+(count===1?" scan":" scans");
}
document.addEventListener("input",filterRows);filterRows();
</script></html>`;
}
