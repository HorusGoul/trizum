import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { datasetSchema, prepare, type Sample } from "./dataset";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { z } from "zod";
import type { Transport } from "./transport";

export const localPipeline = z.enum(["vision", "vision-fast", "clairic-mlx", "clairic-text"]);

// JavaScript for Automation is the system bridge to Vision. Pipe the prepared image
// over stdin to keep image contents out of process arguments and temporary files.
const visionScript = `
ObjC.import('Vision')
const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
const handler = $.VNImageRequestHandler.alloc.initWithDataOptions(data,$({}))
const request = $.VNRecognizeTextRequest.alloc.init
request.recognitionLevel = level
request.usesLanguageCorrection = false
request.automaticallyDetectsLanguage = level === 0
const error = Ref()
if(!handler.performRequestsError($([request]),error))throw Error("Recognition failed")
const lines = []
for(let i=0;i<request.results.count;i++){
  const result = request.results.objectAtIndex(i)
  const box = result.boundingBox
  lines.push({text: ObjC.unwrap(result.topCandidates(1).firstObject.string), x:box.origin.x,y:1-box.origin.y-box.size.height/2,height:box.size.height})
}
JSON.stringify(lines)
`;

const lines = z.array(
  z.object({ text: z.string(), x: z.number(), y: z.number(), height: z.number() }),
);

export async function vision(image: string, fast: boolean) {
  if (process.platform !== "darwin") throw new Error("Apple Vision requires macOS");

  const input = await sharp(Buffer.from(image.slice(image.indexOf(",") + 1), "base64"))
    .resize(1920, 1920, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();

  const output = execFileSync(
    "/usr/bin/osascript",
    ["-l", "JavaScript", "-e", `const level = ${fast ? 1 : 0}\n${visionScript}`],
    { input, encoding: "utf8", timeout: 10000, stdio: ["pipe", "pipe", "pipe"] },
  );

  return lines.parse(JSON.parse(output));
}

export async function captureVision(
  selected: Sample[],
  manifest: string,
  target: string,
  capture: "fast" | "accurate",
) {
  const output = dirname(target);
  // Vision may return boxes extending beyond the edge of a cropped image.
  const bound = (n: number) => Math.max(0, Math.min(1, n));
  const captured: Sample[] = [];
  await mkdir(output, { recursive: true, mode: 0o700 });

  for (const sample of selected) {
    const image = await prepare(sample, manifest);
    const start = performance.now();

    let lines: NonNullable<Sample["ocr"]>["lines"] = [];
    let failure: NonNullable<Sample["ocr"]>["failure"];

    try {
      lines = (await vision(image, capture === "fast")).map(({ text, x, y, height }) => ({
        text,
        x: bound(x),
        y: bound(y),
        height: bound(height),
      }));
    } catch (error) {
      failure =
        error instanceof Error && "code" in error && error.code === "ETIMEDOUT"
          ? "timeout"
          : "error";
    }

    const ms = performance.now() - start;
    captured.push({
      ...sample,
      image: sample.image ? relative(output, resolve(dirname(manifest), sample.image)) : undefined,
      ocr: {
        platform: capture === "fast" ? "macos-fast" : "macos-accurate",
        lines,
        failure,
        ms,
        imageDigest: createHash("sha256").update(image).digest("hex"),
      },
    });

    if (captured.length % 50 === 0)
      process.stdout.write(captured.length + " captures · " + capture + "\n");
  }

  await writeFile(target, JSON.stringify(datasetSchema.parse(captured)), {
    mode: 0o600,
    flag: "wx",
  });
}

export function mlx(send = fetch): Transport {
  return async (model, input, signal) => {
    if (model !== "@cf/cloudflare/clairic-flash" || !("fields" in input))
      throw new Error("Expected Clairic Flash extraction");
    const key = process.env.CLAIRIC_API_KEY;

    const headers = new Headers({ "Content-Type": "application/json" });

    if (key) headers.set("Authorization", "Bearer " + key);

    const response = await send("http://127.0.0.1:8093/v1/systemone", {
      method: "POST",
      redirect: "error",
      signal,
      headers,
      body: JSON.stringify(input),
    });

    if (!response.ok) throw new Error("Local inference failed");

    return z.json().parse(await response.json());
  };
}
