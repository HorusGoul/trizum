import { createRoute } from "@hono/zod-openapi";
import {
  featureFlagsErrorResponseSchema,
  featureFlagsRequestSchema,
  featureFlagsResponseSchema,
} from "../../src/lib/api/featureFlagsContract";

export const evaluateFeatureFlagsRoute = createRoute({
  method: "post",
  operationId: "evaluateFeatureFlags",
  path: "/",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: featureFlagsRequestSchema } },
    },
  },
  responses: {
    200: {
      description:
        "The Worker build version and every client feature flag evaluated for the signed-in account, or for the anonymous device when signed out. Each flag falls back to its default, with an OpenFeature error code, when its evaluation fails.",
      content: { "application/json": { schema: featureFlagsResponseSchema } },
    },
    400: {
      description: "Invalid evaluation context, or a body that is not valid JSON.",
      content: { "application/json": { schema: featureFlagsErrorResponseSchema } },
    },
    415: {
      description: "The request body is not `application/json`.",
      content: { "application/json": { schema: featureFlagsErrorResponseSchema } },
    },
    500: {
      description: "An unexpected failure; the app keeps its last evaluation.",
      content: { "application/json": { schema: featureFlagsErrorResponseSchema } },
    },
    503: {
      description: "The session could not be checked; the app keeps its last evaluation.",
      content: { "application/json": { schema: featureFlagsErrorResponseSchema } },
    },
  },
  summary: "Evaluate client feature flags",
  tags: ["App"],
});
