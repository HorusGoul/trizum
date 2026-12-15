import { isVisionCandidate } from "./visionModels";
import { pipelineSchema, type Pipeline } from "./run";

export function supportsItems(pipeline: Pipeline) {
  return (
    !isVisionCandidate(pipeline) &&
    !pipeline.startsWith("gemma-compact") &&
    pipeline !== "gemma-grouping+clef-2" &&
    !pipeline.startsWith("clairic-flash-text") &&
    !needsCapture(pipeline)
  );
}

export function needsCapture(pipeline: string) {
  return (
    pipeline.startsWith("ocr-flash") ||
    pipeline.startsWith("native") ||
    pipeline.startsWith("hybrid")
  );
}

export function comparisons(items: boolean, captures: boolean) {
  return pipelineSchema.options.filter(
    (p) =>
      !isVisionCandidate(p) &&
      !p.startsWith("gemma-compact") &&
      p !== "gemma-grouping+clef-2" &&
      !p.startsWith("ocr-flash") &&
      (!items || supportsItems(p)) &&
      (captures || !needsCapture(p)),
  );
}

export function maxRequests(pipelines: Pipeline[], cases: number) {
  return (
    cases *
    pipelines.reduce((count, pipeline) => {
      const extraction = pipeline.startsWith("native") ? 0 : 1;

      return count + extraction + Number(pipeline.includes("+"));
    }, 0)
  );
}

// A job owns one receipt at a time. Never issue concurrent requests for
// competing pipelines on the same receipt.
export async function forEachCase<T>(
  samples: T[],
  jobs: number,
  work: (sample: T, index: number) => Promise<void>,
) {
  const pending = samples.entries();
  let stopped = false;

  async function worker() {
    for (const [index, sample] of pending) {
      if (stopped) return;

      try {
        await work(sample, index);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(jobs, samples.length) }, worker));
}
