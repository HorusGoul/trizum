import { cors } from "hono/cors";
import { isTrustedOrigin } from "./auth-origins";

export function createApiCorsMiddleware() {
  return cors({
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    credentials: true,
    maxAge: 600,
    origin: (origin, c) => {
      if (!origin) {
        return undefined;
      }

      return isTrustedOrigin(origin, c.env, new URL(c.req.url)) ? origin : undefined;
    },
  });
}
