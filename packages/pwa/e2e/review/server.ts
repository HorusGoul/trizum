/// <reference types="node" />

/**
 * Visual review gallery. Serves every captured screen in dark and light mode,
 * reloads the open page when screenshots change, and can run the capture suite
 * on request. Start it with `vp run --filter @trizum/pwa review`.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  maxScrollShots,
  reviewGroups,
  reviewModes,
  reviewScreens,
  reviewShotFileName,
  type ReviewMode,
} from "./screens.ts";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outputDir = path.resolve(packageDir, process.env.VISUAL_REVIEW_DIR ?? "visual-review");
const port = Number(process.env.VISUAL_REVIEW_PORT ?? 4310);
const host = "127.0.0.1";

interface CaptureStatus {
  state: "idle" | "running" | "passed" | "failed";
  /** Tail of the capture output, shown when a run fails. */
  log: string;
}

const listeners = new Set<ServerResponse>();
let captureStatus: CaptureStatus = { state: "idle", log: "" };
let captureProcess: ChildProcess | null = null;

function shotVersion(mode: ReviewMode, fileName: string) {
  const filePath = path.join(outputDir, mode, fileName);

  return existsSync(filePath) ? Math.round(statSync(filePath).mtimeMs) : null;
}

/** Screens with the screenshots that exist on disk right now. */
function readManifest() {
  return {
    capture: captureStatus,
    groups: reviewGroups.map((group) => ({
      title: group,
      screens: reviewScreens
        .filter((screen) => screen.group === group)
        .flatMap((screen) => {
          const shots = "scroll" in screen ? maxScrollShots : 1;

          return Array.from({ length: shots }, (_, index) => {
            const fileName = reviewShotFileName(screen.id, index + 1);

            const versions = Object.fromEntries(
              reviewModes.map((mode) => [mode, shotVersion(mode, fileName)]),
            );

            return {
              screenId: screen.id,
              fileName,
              title: index === 0 ? screen.title : `${screen.title} (scrolled ${index + 1})`,
              versions,
              required: index === 0,
            };
          }).filter((shot) => shot.required || reviewModes.some((mode) => shot.versions[mode]));
        }),
    })),
  };
}

function broadcast() {
  const payload = `data: ${JSON.stringify(readManifest())}\n\n`;

  for (const listener of listeners) listener.write(payload);
}

let broadcastTimer: NodeJS.Timeout | undefined;

function scheduleBroadcast() {
  clearTimeout(broadcastTimer);
  broadcastTimer = setTimeout(broadcast, 250);
}

/** Run the capture suite for the screens the gallery currently shows. */
function startCapture(requestedIds: readonly string[]) {
  if (captureProcess) return;

  const args = ["exec", "playwright", "test", "--config", "playwright.review.config.ts"];

  const screenIds = reviewScreens
    .map((screen) => screen.id)
    .filter((id) => requestedIds.includes(id));

  if (screenIds.length === 0) {
    captureStatus = { state: "failed", log: "No screen matches the current filter." };
    broadcast();

    return;
  }

  // Tests are titled "<mode> <screen id>"; match the ids exactly.
  if (screenIds.length < reviewScreens.length) args.push("--grep", ` (${screenIds.join("|")})$`);

  captureStatus = { state: "running", log: "" };
  broadcast();

  const child = spawn("vp", args, { cwd: packageDir, env: process.env });
  captureProcess = child;

  const collect = (chunk: Buffer) => {
    process.stdout.write(chunk);
    captureStatus = {
      ...captureStatus,
      log: `${captureStatus.log}${chunk.toString()}`.slice(-4000),
    };
  };

  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("close", (code) => {
    captureProcess = null;
    captureStatus = { state: code === 0 ? "passed" : "failed", log: captureStatus.log };
    broadcast();
  });
}

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>trizum visual review</title>
<style>
:root{color-scheme:light dark;--page:#fafafa;--text:#171717;--muted:#737373;--fill:#ececec;--strong:#171717;--on-strong:#fff;--ring:#3b82f6;--danger:#dc2626}
@media (prefers-color-scheme:dark){:root{--page:#111;--text:#fafafa;--muted:#a3a3a3;--fill:#262626;--strong:#fafafa;--on-strong:#171717;--danger:#f87171}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--text);font:14px/1.4 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif}
main{max-width:1600px;margin:0 auto;padding:20px}
.bar{position:sticky;top:0;z-index:1;display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:12px 0;background:var(--page)}
.seg{display:inline-flex;background:var(--fill);border-radius:999px;padding:3px}
button,input{font:inherit;color:inherit}
.seg button{font-size:13px;border:0;background:none;color:var(--muted);padding:6px 14px;border-radius:999px;cursor:pointer}
.seg button[aria-pressed=true]{background:var(--strong);color:var(--on-strong)}
.action{border:0;border-radius:999px;padding:8px 16px;background:var(--strong);color:var(--on-strong);cursor:pointer;font-size:13px}
.action:disabled{opacity:.5;cursor:default}
input{border:0;border-radius:999px;padding:8px 14px;background:var(--fill);font-size:13px;min-width:0;width:180px}
:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.status{font-size:12px;color:var(--muted)}
.status[data-state=failed]{color:var(--danger)}
pre{white-space:pre-wrap;font-size:11px;background:var(--fill);border-radius:12px;padding:12px;max-height:240px;overflow:auto}
h2{font-size:15px;margin:24px 0 10px;font-weight:600}
h2 span{font-weight:400;color:var(--muted);font-size:12px;margin-left:6px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(var(--cols),minmax(0,1fr))}
figure{margin:0;cursor:zoom-in;border-radius:12px}
.shots{display:flex;gap:4px}
.shots>*{display:block;flex:1;min-width:0;width:100%;aspect-ratio:390/844;border-radius:10px;background:var(--fill)}
.shots .missing{display:grid;place-items:center;font-size:11px;color:var(--muted);text-align:center;padding:8px}
figcaption{font-size:12px;color:var(--muted);margin-top:6px;overflow-wrap:anywhere}
body[data-mode=dark] .light,body[data-mode=light] .dark{display:none}
body{--cols:2}
body[data-mode=both]{--cols:1}
@media (min-width:640px){body{--cols:4}body[data-mode=both]{--cols:2}}
@media (min-width:1100px){body{--cols:6}body[data-mode=both]{--cols:3}}
figure.open{grid-column:1/-1;cursor:zoom-out}
figure.open .shots{gap:16px;justify-content:center}
figure.open .shots>*{display:block!important;flex:0 1 390px;max-width:390px}
</style>
</head>
<body data-mode="both">
<main>
<div class="bar">
  <div class="seg" role="group" aria-label="Mode">
    <button data-mode="both" aria-pressed="true">Dark + light</button>
    <button data-mode="dark" aria-pressed="false">Dark</button>
    <button data-mode="light" aria-pressed="false">Light</button>
  </div>
  <input id="filter" type="search" placeholder="Filter screens" aria-label="Filter screens">
  <button id="capture" class="action">Recapture</button>
  <span id="status" class="status" role="status"></span>
</div>
<pre id="log" hidden></pre>
<div id="gallery"></div>
</main>
<script>
const modes = ${JSON.stringify(reviewModes)};
const gallery = document.getElementById("gallery");
const filter = document.getElementById("filter");
const captureButton = document.getElementById("capture");
const statusLine = document.getElementById("status");
const log = document.getElementById("log");
const statusText = { idle: "", running: "Capturing…", passed: "Capture finished", failed: "Capture failed" };
let manifest = null;
let openShot = null;

function matchesFilter(shot) {
  return (shot.title + " " + shot.fileName).toLowerCase().includes(filter.value.trim().toLowerCase());
}

/** Recapture exactly the screens the filter is showing. */
function visibleScreenIds() {
  if (!manifest) return [];
  const shots = manifest.groups.flatMap((group) => group.screens).filter(matchesFilter);
  return [...new Set(shots.map((shot) => shot.screenId))];
}

function render() {
  if (!manifest) return;
  gallery.replaceChildren();

  for (const group of manifest.groups) {
    const shots = group.screens.filter(matchesFilter);
    if (shots.length === 0) continue;

    const heading = document.createElement("h2");
    heading.textContent = group.title;
    const count = document.createElement("span");
    count.textContent = shots.length + " screenshots";
    heading.append(count);

    const grid = document.createElement("div");
    grid.className = "grid";

    for (const shot of shots) {
      const figure = document.createElement("figure");
      figure.tabIndex = 0;
      figure.classList.toggle("open", openShot === shot.fileName);
      const row = document.createElement("div");
      row.className = "shots";

      for (const mode of modes) {
        const version = shot.versions[mode];
        const cell = document.createElement(version ? "img" : "div");
        cell.className = mode + (version ? "" : " missing");
        if (version) {
          cell.loading = "lazy";
          cell.alt = shot.title + ", " + mode;
          cell.src = "/shots/" + mode + "/" + encodeURIComponent(shot.fileName) + "?v=" + version;
        } else {
          cell.textContent = "Not captured (" + mode + ")";
        }
        row.append(cell);
      }

      const caption = document.createElement("figcaption");
      caption.textContent = shot.title;
      figure.append(row, caption);

      const toggle = () => {
        openShot = openShot === shot.fileName ? null : shot.fileName;
        render();
      };
      figure.addEventListener("click", toggle);
      figure.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggle();
        }
      });
      grid.append(figure);
    }

    gallery.append(heading, grid);
  }

  const capture = manifest.capture;
  captureButton.disabled = capture.state === "running";
  statusLine.dataset.state = capture.state;
  statusLine.textContent = statusText[capture.state];
  log.hidden = capture.state !== "failed";
  log.textContent = capture.log;
}

document.querySelectorAll(".seg button").forEach((button) => {
  button.addEventListener("click", () => {
    document.body.dataset.mode = button.dataset.mode;
    document.querySelectorAll(".seg button").forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
  });
});
filter.addEventListener("input", render);
captureButton.addEventListener("click", () => {
  fetch("/capture?screens=" + encodeURIComponent(visibleScreenIds().join(",")), { method: "POST" });
});
new EventSource("/events").addEventListener("message", (event) => {
  manifest = JSON.parse(event.data);
  render();
});
</script>
</body>
</html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${host}:${port}`);

  if (url.pathname === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);

    return;
  }

  if (url.pathname === "/events") {
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    response.write(`data: ${JSON.stringify(readManifest())}\n\n`);
    listeners.add(response);
    request.on("close", () => listeners.delete(response));

    return;
  }

  if (url.pathname === "/capture" && request.method === "POST") {
    startCapture((url.searchParams.get("screens") ?? "").split(","));
    response.writeHead(202).end();

    return;
  }

  const shot = /^\/shots\/(dark|light)\/([^/]+\.png)$/.exec(decodeURIComponent(url.pathname));

  if (shot?.[1] && shot[2]) {
    const filePath = path.join(outputDir, shot[1], path.basename(shot[2]));

    readFile(filePath).then(
      (file) => {
        response
          .writeHead(200, { "content-type": "image/png", "cache-control": "max-age=31536000" })
          .end(file);
      },
      () => {
        response.writeHead(404).end();
      },
    );

    return;
  }

  response.writeHead(404).end();
});

for (const mode of reviewModes) {
  const modeDir = path.join(outputDir, mode);

  mkdirSync(modeDir, { recursive: true });
  readdirSync(modeDir);
  watch(modeDir, scheduleBroadcast);
}

server.listen(port, host, () => {
  process.stdout.write(`Visual review gallery: http://${host}:${port}\n`);

  if (process.argv.includes("--capture")) startCapture(reviewScreens.map((screen) => screen.id));
});
