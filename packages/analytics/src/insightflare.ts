import { z } from "zod";

const collectConfigSchema = z.object({
  siteId: z.string(),
  collectToken: z
    .string()
    .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    .max(4096),
});

const v7ConfigSchema = z.object({ site: z.string(), sdkBuild: z.string().min(1) });

/** Parse only configuration. Never execute the SDK or follow its endpoint. */
export function readCollectConfig(
  script: string,
  siteId: string,
): { collectToken?: string } | undefined {
  // v7 appends its configuration and still accepts tokenless legacy /collect requests.
  if (script.includes('version:"7"')) {
    const start = script.lastIndexOf('})({"site":');

    if (start < 0 || !script.trimEnd().endsWith(");")) return;

    try {
      const config = v7ConfigSchema.safeParse(JSON.parse(script.trimEnd().slice(start + 3, -2)));

      if (config.success && config.data.site === siteId) return {};
    } catch {
      return;
    }

    return;
  }

  const collectToken = readCollectToken(script, siteId);

  if (collectToken) return { collectToken };
}

/** InsightFlare v6 puts JSON configuration before its SDK. */
export function readCollectToken(script: string, siteId: string): string | undefined {
  const match = script.match(
    /^(?:"use strict";)?globalThis\["__insightflare_tracker_runtime_config__"\] = (\{[^\n]+\});\r?\n/,
  );

  if (!match) return;

  try {
    const config = collectConfigSchema.safeParse(JSON.parse(match[1]));

    if (config.success && config.data.siteId === siteId) return config.data.collectToken;
  } catch {
    // An upstream format change disables collection; there is no script fallback.
  }
}
