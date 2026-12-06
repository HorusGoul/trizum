import { createRoute } from "@hono/zod-openapi";
import { appConfigSchema } from "../../src/lib/api/appConfigContract";

export const getAppConfigRoute = createRoute({
  method: "get",
  operationId: "getAppConfig",
  path: "/",
  responses: {
    200: {
      description:
        "Client configuration: the forced-update version limit, or null when off, and the version this Worker was built from.",
      content: { "application/json": { schema: appConfigSchema } },
    },
  },
  summary: "Get client app configuration",
  tags: ["App"],
});
