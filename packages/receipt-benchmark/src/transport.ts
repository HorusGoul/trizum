import type { compactFormat } from "./compact";
import type { QueryInput } from "./visionModels";
import { z } from "zod";
import { providerResponseSchema, type ReceiptAI } from "../../pwa/api/premium/receiptExtraction";
import {
  verificationSchema,
  type ReceiptVerificationInput,
} from "../../pwa/api/premium/receiptVerification";
import type { ClairicInput } from "./clairic";
import type { OcrFlashInput } from "./ocrFlash";

export const rates = {
  "@cf/qwen/qwen3.8-27b": [0.45, 3.2],
  "@cf/deepseek-ai/deepseek-v4.1-flash-1214": [0.3, 1.2],
  "@cf/moondream/moondream3.1-9B-A2B": [0.3, 1.0],
  "@cf/google/gemma-4-26b-a4b-it": [0.1, 0.3],
  "@cf/cloudflare/clef": [0.24, 0],
  "@cf/cloudflare/clef-2": [0.24, 0],
  "@cf/cloudflare/clairic": [0.24, 0],
  "@cf/cloudflare/clairic-flash": [0.1, 0],
} satisfies Record<string, [number, number]>;

export type Model = keyof typeof rates;

type GemmaRequest = Extract<Parameters<ReceiptAI["run"]>[1], { messages: unknown }>;

type Input =
  | (Omit<GemmaRequest, "messages" | "response_format"> & {
      response_format: GemmaRequest["response_format"] | typeof compactFormat;
      messages: readonly [{ role: "system"; content: string }, GemmaRequest["messages"][1]];
    })
  | QueryInput
  | ClairicInput
  | OcrFlashInput
  | (Omit<ReceiptVerificationInput, "model"> & { model: "clef" | "clef-2" });

export type Transport = (
  model: Model,
  input: Input,
  signal?: AbortSignal,
) => Promise<z.infer<ReturnType<typeof z.json>>>;

const envelope = z.object({ success: z.literal(true), result: z.json() });

const usage = z.object({
  usage: z.object({
    input_tokens: z.number().nonnegative().optional(),
    output_tokens: z.number().nonnegative().optional(),
    prompt_tokens: z.number().nonnegative().optional(),
    completion_tokens: z.number().nonnegative().optional(),
  }),
});

export function cost(model: Model, response: z.infer<ReturnType<typeof z.json>>) {
  const tokens = usage.safeParse(response).data?.usage;

  const input = tokens?.input_tokens ?? tokens?.prompt_tokens;
  const output = tokens?.output_tokens ?? tokens?.completion_tokens;
  const [read, write] = rates[model];

  if (input === undefined || (write && output === undefined)) return null;

  return (input * read + (output ?? 0) * write) / 1_000_000;
}

export class InferenceError extends Error {
  constructor(readonly status: number) {
    super("Inference failed");
  }
}

export function cloudflare(account: string, token: string, send = fetch): Transport {
  if (!/^[a-f0-9]{32}$/i.test(account) || !token) throw new Error("Missing Cloudflare credentials");

  return async (model, input, signal) => {
    const response = await send(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal,
        redirect: "error",
      },
    );

    if (!response.ok) throw new InferenceError(response.status);

    return envelope.parse(await response.json()).result;
  };
}

export function provider(call: Transport, verifier: "clef" | "clef-2"): ReceiptAI {
  return {
    async run(model, input, options) {
      if ("questions" in input) {
        const response = await call(
          `@cf/cloudflare/${verifier}`,
          { ...input, model: verifier },
          options?.signal,
        );

        return verificationSchema.parse(response);
      }

      return providerResponseSchema.parse(await call(model, input, options?.signal));
    },
  };
}
