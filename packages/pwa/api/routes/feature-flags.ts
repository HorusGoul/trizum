import { OpenAPIHono } from "@hono/zod-openapi";
import { ErrorCode, StandardResolutionReasons } from "@openfeature/server-sdk";
import { hasPrivacySignal } from "@trizum/analytics";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { evaluateFeatureFlagsRoute } from "../contracts/feature-flags";
import { createAuth, getSessionWithoutRefresh } from "../auth";
import type { ApiEnv, ApiHonoEnv } from "../env";
import {
  createFeatureFlagEvaluator,
  type CreateFlagshipProvider,
  type FeatureFlagEvaluationContext,
} from "../featureFlags";
import { clientFeatureFlags } from "../../src/lib/featureFlags/clientFlags";
import {
  getFeatureFlagDefinition,
  type FeatureFlagRegistry,
} from "../../src/lib/featureFlags/registry";
import {
  featureFlagEvaluationSchema,
  type FeatureFlagEvaluation,
  type FeatureFlagsClientContext,
  type FeatureFlagsResponse,
} from "../../src/lib/api/featureFlagsContract";
import { getLogger } from "../../src/lib/log.js";

const logger = getLogger("api", "featureFlags");

type Authenticate = (
  env: ApiEnv,
  context: Pick<ExecutionContext, "waitUntil">,
  request: Request,
) => Promise<string | null>;

const requestCountrySchema = z.object({ country: z.string().regex(/^[A-Z]{2}$/) });

/**
 * Plain `application/json`, with optional parameters such as `charset`. Every
 * value it accepts also passes Hono's JSON validator, so a body it lets
 * through is never rejected later with a different status. Suffixed types such
 * as `application/vnd.example+json` get the same JSON 415.
 */
const jsonContentTypePattern = /^application\/json(;\s*[a-zA-Z0-9-]+=([^;]+))*$/i;

const UNSUPPORTED_MEDIA_TYPE_ERROR = "Expected an application/json body.";

const INVALID_CONTEXT_ERROR = "Invalid feature flag context.";

/**
 * Builds the context Flagship targets on. Identity and country come from the
 * server; the client only supplies hints that are validated by the contract.
 *
 * Targeting keys are namespaced here, never by the client: `user:<id>` for a
 * verified account and `anon:<key>` for a signed-out device, so no anonymous
 * caller can ever produce an account's targeting key.
 */
export function buildFeatureFlagEvaluationContext({
  clientContext,
  country,
  privacySignal,
  userId,
}: {
  clientContext: FeatureFlagsClientContext;
  country: string | undefined;
  /** The request carried Do Not Track or Global Privacy Control. */
  privacySignal: boolean;
  userId: string | null;
}): FeatureFlagEvaluationContext {
  const context: FeatureFlagEvaluationContext = {
    authenticated: userId !== null,
    platform: clientContext.platform,
  };

  if (userId !== null) {
    // A signed-in account always targets by its verified ID, never a client value.
    context.targetingKey = `user:${userId}`;
  } else if (clientContext.targetingKey && !privacySignal) {
    context.targetingKey = `anon:${clientContext.targetingKey}`;
  }

  if (clientContext.appVersion) context.appVersion = clientContext.appVersion;

  if (clientContext.locale) context.locale = clientContext.locale;

  if (country) context.country = country;

  return context;
}

/** Cloudflare's two-letter country for the client's IP, when the edge supplies one. */
function getRequestCountry(request: Request): string | undefined {
  const parsed = requestCountrySchema.safeParse(request.cf);

  return parsed.success ? parsed.data.country : undefined;
}

/** The same Do Not Track and Global Privacy Control check the analytics proxy applies. */
function hasRequestPrivacySignal(request: Request) {
  return hasPrivacySignal({
    doNotTrack: request.headers.get("DNT"),
    globalPrivacyControl: request.headers.get("Sec-GPC") === "1",
  });
}

export function createFeatureFlagsRoute({
  authenticate = async (env, context, request) => {
    const session = await getSessionWithoutRefresh(
      createAuth(env, context, request),
      request.headers,
    );

    return session?.user.id ?? null;
  },
  createProvider,
  registry = clientFeatureFlags,
}: {
  authenticate?: Authenticate;
  createProvider?: CreateFlagshipProvider;
  /** The client allowlist; tests inject one with every value type. */
  registry?: FeatureFlagRegistry;
} = {}) {
  const app = new OpenAPIHono<ApiHonoEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json({ error: INVALID_CONTEXT_ERROR }, 400);
      }
    },
  });

  app.use(async (c, next) => {
    // Evaluations are per account or device; no shared cache may store them, errors included.
    c.header("Cache-Control", "private, no-store");

    if (
      c.req.method === "POST" &&
      !jsonContentTypePattern.test(c.req.header("Content-Type") ?? "")
    ) {
      return c.json({ error: UNSUPPORTED_MEDIA_TYPE_ERROR }, 415);
    }

    await next();
  });

  app.onError((error, c) => {
    c.header("Cache-Control", "private, no-store");

    // Hono's JSON validator throws a 400 for an empty or malformed body.
    if (error instanceof HTTPException && error.status === 400) {
      return c.json({ error: INVALID_CONTEXT_ERROR }, 400);
    }

    // Hono's own media-type check, should a body ever reach it past the one above.
    if (error instanceof HTTPException && error.status === 415) {
      return c.json({ error: UNSUPPORTED_MEDIA_TYPE_ERROR }, 415);
    }

    logger.error("Feature flag request failed", { reason: "unexpected_error" });

    return c.json({ error: "Feature flags are unavailable." }, 500);
  });

  return app.openapi(evaluateFeatureFlagsRoute, async (c) => {
    const { context: clientContext } = c.req.valid("json");
    let userId: string | null;

    try {
      userId = await authenticate(c.env, c.executionCtx, c.req.raw);
    } catch {
      // Never the error itself: its cause can carry SQL parameters such as the session token.
      logger.warning("Feature flag session check failed", { reason: "session_lookup_failed" });

      // Answering as signed out would hand an account anonymous evaluations.
      return c.json({ error: "Feature flags are unavailable." }, 503);
    }

    const context = buildFeatureFlagEvaluationContext({
      clientContext,
      country: getRequestCountry(c.req.raw),
      privacySignal: hasRequestPrivacySignal(c.req.raw),
      userId,
    });

    const results = await createFeatureFlagEvaluator(c.env.FLAGS, { createProvider }).evaluateAll(
      registry,
      context,
    );

    const flags: Record<string, FeatureFlagEvaluation> = {};

    for (const [key, result] of Object.entries(results)) {
      const parsed = featureFlagEvaluationSchema.safeParse(result);

      if (parsed.success) {
        flags[key] = parsed.data;
        continue;
      }

      // One malformed result must not take its healthy siblings down with it.
      const definition = getFeatureFlagDefinition(registry, key);

      if (!definition) continue;

      logger.warning("Feature flag result does not fit the contract", { flagKey: key });
      flags[key] = {
        value: definition.defaultValue,
        reason: StandardResolutionReasons.ERROR,
        errorCode: ErrorCode.GENERAL,
      };
    }

    const response: FeatureFlagsResponse = {
      userId,
      latestVersion: import.meta.env.VITE_APP_VERSION,
      flags,
    };

    return c.json(response, 200);
  });
}

export const featureFlagsRoute = createFeatureFlagsRoute();

export type FeatureFlagsRoute = typeof featureFlagsRoute;
