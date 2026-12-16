import { type Run, pairedRows, summary, escape, pct, ms, table, cells } from "./report";
import type { Row } from "./score";
import { DatasetError } from "./sources";

const cohorts = [
  ["Public photos and invoices", ["cord", "pt", "restaurant"]],
  ["CORD · Indonesia", ["cord"]],
  ["Portuguese receipts and invoices", ["pt"]],
  ["Restaurant photos", ["restaurant"]],
  ["Generated receipts", ["multilingual"]],
] as const;

export function breakdown(runs: Run[]) {
  const sections = [];

  if (runs.some((r) => !r.live))
    throw new DatasetError("Cannot compare simulations to measured results.");

  for (const [name, sources] of cohorts) {
    for (const items of [false, true]) {
      const rows = runs
        .filter((r) => r.items === items)
        .flatMap((r) => pairedRows(r.rows))
        .filter((row) => sources.some((source) => row.tags.includes(source)));

      if (!rows.length) continue;

      if (
        sources.length > 1 &&
        sources.filter((source) => rows.some((row) => row.tags.includes(source))).length < 2
      )
        continue;
      const cases = caseKeys(rows);
      const groups = summary(rows);

      for (const entry of groups) {
        const samples = rows.filter((r) => r.pipeline === entry.pipeline);

        if (samples.length !== cases.size || caseKeys(samples).size !== cases.size)
          throw new DatasetError("Compare the same receipt IDs and rounds once per pipeline.");
      }

      const stats = groups.sort((a, b) =>
        items ? (b.itemF1 ?? 0) - (a.itemF1 ?? 0) : b.total.correct - a.total.correct,
      );

      sections.push({ name, items, stats });

      // Keep the all-attempt view first. This separate matched subset controls
      // for transient failures but can disproportionately exclude hard cases.
      if (sources.length > 1 && !items && groups.length > 1) {
        const failed = caseKeys(rows.filter((row) => row.status !== "ok"));

        if (failed.size && failed.size < cases.size) {
          const completed = rows.filter((row) => !failed.has(caseKey(row)));
          sections.push({
            name: "Public photos and invoices · all pipelines completed",
            items,
            stats: summary(completed).sort((a, b) => b.total.correct - a.total.correct),
          });
        }
      }
    }
  }

  if (!sections.length) throw new DatasetError("No recognized public dataset tags.");

  return sections;
}

function caseKey(row: Row) {
  return JSON.stringify([row.id, row.round]);
}

function caseKeys(rows: Row[]) {
  return new Set(rows.map(caseKey));
}

export function overview(sections: ReturnType<typeof breakdown>) {
  const options = sections
    .map(
      ({ name, items }, index) =>
        `<option value="${index}">${name} · ${items ? "Items" : "Suggestions"}</option>`,
    )
    .join("");

  const content = sections
    .map(({ items, stats }, i) => {
      const transcription = stats.find((s) => s.transcribed)?.transcribed;

      const reading = transcription
        ? `<p>Local OCR contained the labeled amount on ${transcription.found} of ${transcription.labeled} compact Gemma cases. A matching number may also appear on a subtotal or payment line.</p>`
        : "";

      const rows = stats
        .map((s) => {
          const fraction = items
            ? s.itemF1
            : s.total.labeled
              ? s.total.correct / s.total.labeled
              : null;

          const bar = `<div class="fraction">${pct(fraction)}<div><i style="width:${100 * (fraction ?? 0)}%"></i></div></div>`;

          return `<tr>${cells([escape(s.pipeline), bar, ...(items ? [s.matchedLines + " / " + s.expectedLines, s.returnedLines] : [s.total.correct + " / " + s.total.labeled, s.total.wrong, s.rawTotal ? s.rawTotal.correct + " / " + s.rawTotal.wrong : "—", s.fastCorrect ?? "—", s.fastWrong ?? "—", pct(s.titleCoverage), s.money.labeled ? s.money.correct + " / " + s.money.labeled : "—"]), ms(s.p50), ms(s.p95), s.errors, s.timeouts, s.rateLimited, s.calls ?? "—"])}</tr>`;
        })
        .join("");

      const headings = items
        ? ["Row F1", "Matched / labeled", "Returned"]
        : [
            "Correct share",
            "Right / labeled",
            "Wrong",
            "Raw right / wrong",
            "Right ≤2s",
            "Wrong ≤2s",
            "Title offered",
            "Right pairs",
          ];

      const note = items
        ? "Exact rows require matching names, quantities and both prices. F1 combines precision and recall. Failed scans count as missing rows."
        : "Correct share counts exact amounts among labeled receipts. Raw compares OCR amounts before checking currency. Paired rows reuse the same calls. Compact OCR adds measured recognition time in sequence. Right pairs require a labeled currency too. Title coverage uses successful scans with a positive title label. The all-completed subset excludes a receipt for every pipeline if any scan failed.";

      return `<section ${i ? "hidden" : ""}><h2>${stats[0].scans} scans per configuration</h2>${reading}<p>${note}</p>${table(["Configuration", ...headings, "Median", "p95", "Errors", "Timeouts", "HTTP 429", "Calls"], rows)}</section>`;
    })
    .join("");

  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>Receipt benchmark · trizum</title>
<style>body{margin:auto;max-width:1450px;padding:clamp(16px,4vw,54px);font:14px/1.5 system-ui;color:#162f32;background:#f6f8f6}h1{font-size:clamp(28px,4vw,44px);letter-spacing:-.04em;margin:4px 0 24px}h2{font-size:18px;margin:32px 0 4px}p,footer{color:#4b6061;max-width:86ch;margin:0 0 22px}select{font:inherit;border:1px solid #b2c7c1;border-radius:8px;padding:10px;max-width:100%;background:white;color:inherit}.scroll{overflow:auto;background:white;border-radius:10px;margin-bottom:24px}table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:13px;font-variant-numeric:tabular-nums}th,td{text-align:right;border-bottom:1px solid #e8edea;padding:13px 10px}th{font-size:12px;background:#edf2f0}td:first-child,th:first-child{text-align:left;position:sticky;left:0;background:#f0f5f2;font-weight:600}tr:hover td{background:#e8f4ee}.fraction{display:flex;align-items:center;justify-content:space-between;gap:12px}.fraction div{background:#e0eae7;width:88px;border-radius:5px;overflow:hidden}.fraction i{display:block;height:8px;background:#007966}b{color:#006956;font-size:12px;letter-spacing:.13em}</style>
<main><b>TRIZUM &nbsp; / &nbsp; RECEIPTS</b><h1>Expense benchmark</h1><label>Dataset and task &nbsp;<select>${options}</select></label>${content}
<footer>Times include failed attempts and exclude shared JPEG preparation. Cloud runs use Workers AI REST. Mac Vision includes process startup. Errors include timeouts and rate limits. A dash means no data. Compare cloud and device timings separately.</footer></main>
<script>document.querySelector("select").addEventListener("change",event=>document.querySelectorAll("section").forEach((section,i)=>section.hidden=i!==event.target.selectedIndex))</script></html>`;
}
