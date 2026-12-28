import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import {
  createReadStream,
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { reviewScreens, reviewModes, maxScrollShots } from "./screens.ts";

const directory = resolve(process.argv[2] ?? "visual-review");
const host = process.env.REVIEW_HOST ?? "127.0.0.1";
const port = Number(process.env.REVIEW_PORT ?? 48911);
const secret = join(directory, ".review-key");

if (!existsSync(secret))
  writeFileSync(secret, randomBytes(24).toString("hex"), { mode: 0o600, flag: "wx" });

const path = "/" + readFileSync(secret, "utf8") + "/";
const file = join(directory, "feedback.json");

const ids = new Set(
  reviewScreens.flatMap(({ id }) =>
    reviewModes.flatMap((mode) =>
      Array.from({ length: maxScrollShots }, (_, i) => mode + "/" + id + (i ? "~" + (i + 1) : "")),
    ),
  ),
);

const revision = z.string().regex(/^[a-f0-9]{40}$/);

const image = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .nullable();

const update = z.strictObject({
  id: z.string().refine((id) => ids.has(id)),
  text: z.string().max(12000),
  done: z.boolean(),
  before: z.enum(["main", "base", "previous"]),
  original: revision,
  candidate: revision,
  image,
  reference: image,
  version: z.string().max(80),
  parent: z.string().max(80),
});

const record = update.extend({ savedAt: z.string(), decision: z.string().optional() });

const entries = z
  .array(record)
  .parse(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);

const current = new Map(entries.map((entry) => [entry.id, entry]));
let origin = "";

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");

  if ("http://" + req.headers.host !== origin || !req.url?.startsWith(path)) {
    res.writeHead(404).end();

    return;
  }

  const route = req.url.slice(path.length);

  if (req.method === "GET" && route === "") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    createReadStream(join(directory, "review.html"))
      .on("error", () => res.destroy())
      .pipe(res);

    return;
  }

  if (route !== "feedback") {
    res.writeHead(404).end();

    return;
  }

  res.setHeader("Content-Type", "application/json");

  if (req.method === "GET") {
    res.end(JSON.stringify([...current.values()]));

    return;
  }

  if (
    req.method !== "POST" ||
    req.headers.origin !== origin ||
    req.headers["content-type"] !== "application/json"
  ) {
    res.writeHead(403).end();

    return;
  }

  try {
    let body = "";
    req.setEncoding("utf8");

    for await (const chunk of req) {
      body += chunk;

      if (body.length > 16000000) {
        res.writeHead(413).end();

        return;
      }
    }

    const batch = z.array(update).min(1).max(ids.size).parse(JSON.parse(body));

    if (new Set(batch.map((entry) => entry.id)).size !== batch.length) {
      res.writeHead(400).end();

      return;
    }

    const snapshot = new Map(current);
    const savedAt = new Date().toISOString();
    const changes = [];

    for (const entry of batch) {
      const previous = current.get(entry.id);

      if (previous?.version === entry.version) continue;

      if ((previous?.version ?? "") !== entry.parent) {
        res.writeHead(409).end(JSON.stringify(previous ?? { id: entry.id, version: "", text: "" }));

        return;
      }

      const decision = entry.done
        ? entry.text.trim()
          ? "approved-minor-changes"
          : "approved"
        : entry.text.trim()
          ? "needs-changes"
          : "unreviewed";

      const next = { ...entry, savedAt, decision };
      snapshot.set(entry.id, next);
      changes.push(next);
    }

    writeFileSync(file + ".tmp", JSON.stringify([...snapshot.values()], null, 2) + "\n", {
      mode: 0o600,
    });

    if (changes.length)
      appendFileSync(
        join(directory, "feedback.jsonl"),
        JSON.stringify({ savedAt, changes }) + "\n",
        { mode: 0o600 },
      );
    renameSync(file + ".tmp", file);

    for (const entry of changes) current.set(entry.id, entry);
    res.end(JSON.stringify({ savedAt }));
  } catch {
    res.writeHead(400).end();
  }
});

server.listen(port, host, () => {
  const address = z.object({ port: z.number() }).parse(server.address());

  origin = "http://" + host + ":" + address.port;
  process.stdout.write(origin + path + "\n");
});
