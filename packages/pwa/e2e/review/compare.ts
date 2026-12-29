import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import {
  reviewGroups,
  reviewModes,
  reviewScreens,
  reviewShotFileName,
  maxScrollShots,
} from "./screens.ts";

const [root, main, base, candidate, previous] = process.argv.slice(2);

if (
  !root ||
  ![main, base, candidate, ...(previous ? [previous] : [])].every((value) =>
    /^[a-f0-9]{40}$/.test(value),
  )
)
  throw new Error("Provide the capture root and full main, redesign and candidate commit IDs.");

const images = new Map<string, string>();

function image(source: string, mode: string, file: string) {
  const path = join(root, source, mode, file);

  if (!existsSync(path)) return null;
  const data = readFileSync(path);
  const hash = createHash("sha256").update(data).digest("hex");

  if (!images.has(hash)) images.set(hash, data.toString("base64"));

  return hash;
}

const items = [];

for (const group of reviewGroups) {
  for (const screen of reviewScreens) {
    if (screen.group !== group) continue;

    for (let shot = 1; shot <= maxScrollShots; shot++) {
      const file = reviewShotFileName(screen.id, shot);

      for (const mode of reviewModes) {
        const captures = {
          main: image("main", mode, file),
          base: image("base", mode, file),
          previous: previous ? image("previous", mode, file) : null,
          candidate: image("candidate", mode, file),
        };

        if (shot > 1 && !Object.values(captures).some(Boolean)) continue;
        items.push({
          group,
          id: mode + "/" + file.slice(0, -4),
          title: screen.title + (shot > 1 ? " · scroll " + shot : ""),
          mode,
          ...captures,
        });
      }
    }
  }
}

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

const icons = Object.fromEntries(
  [
    "layers",
    "search",
    "zoom-in",
    "zoom-out",
    "circle-check",
    "message-square",
    "refresh-cw",
    "circle-dashed",
    "chevron-left",
    "chevron-right",
    "cloud-check",
    "cloud-off",
    "cloud-upload",
    "send",
  ].map((name) => [name, read("../../../ui/node_modules/lucide-static/icons/" + name + ".svg")]),
);

const manifest = JSON.stringify({
  items,
  revisions: { main, base, candidate, previous },
  icons,
  images: Object.fromEntries(images),
}).replaceAll("<", "\\u003c");

const client = stripTypeScriptTypes(read("viewer.ts"));

writeFileSync(
  join(root, "review.html"),
  read("viewer.html")
    .replace("/*DATA*/", () => manifest)
    .replace("/*CLIENT*/", () => client),
);

for (const source of ["main", "base", "candidate"] as const) {
  const missing = items.filter((item) => !item[source]);
  process.stdout.write(
    [
      source,
      items.length - missing.length,
      "of",
      items.length,
      "missing",
      missing.map((item) => item.id).join(", "),
    ].join(" ") + "\n",
  );
}
