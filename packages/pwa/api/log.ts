import { z } from "zod";
import { configurePwaLogging, getLogger } from "../src/lib/log.js";

configurePwaLogging({
  consoleFormat: "json",
  lowestLevel: "info",
});

export const workerLogger = getLogger("api", "worker");
export const authLogger = getLogger("api", "auth");

const BETTER_AUTH_LOG_MESSAGE = "Better Auth log";

/**
 * Better Auth's first argument is not a fixed message: it passes raw database
 * error messages and `Error` instances there too. Every entry therefore uses
 * one fixed message, and the first argument goes through the same redaction as
 * the rest.
 */
export function createBetterAuthLogger() {
  return {
    level: "info" as const,
    // The message is one of `args`, so it is redacted like every other argument.
    log(level: "debug" | "error" | "info" | "warn", ...args: unknown[]) {
      const context = { args: args.map((arg) => authLogArgumentSchema.parse(arg)) };

      switch (level) {
        case "debug":
          authLogger.debug(BETTER_AUTH_LOG_MESSAGE, context);

          return;
        case "error":
          authLogger.error(BETTER_AUTH_LOG_MESSAGE, context);

          return;
        case "warn":
          authLogger.warning(BETTER_AUTH_LOG_MESSAGE, context);

          return;
        case "info":
          authLogger.info(BETTER_AUTH_LOG_MESSAGE, context);

          return;
      }
    },
  };
}

const safeLogTokenSchema = z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/);

const safeLogCodeSchema = z.union([z.number(), safeLogTokenSchema]).optional().catch(undefined);

/** Only an error's name and codes: its message, stack, and cause can hold SQL parameters. */
const authLogErrorSchema = z.instanceof(Error).transform((error) =>
  z
    .object({
      name: safeLogTokenSchema.catch("Error"),
      code: safeLogCodeSchema,
      status: safeLogCodeSchema,
      statusCode: safeLogCodeSchema,
    })
    .parse(error),
);

/**
 * Better Auth passes raw errors and objects to its logger. Their messages,
 * stacks, and causes can include database errors with bound SQL parameters,
 * such as session tokens, so only error names, codes, numbers, and booleans
 * are kept; anything else is replaced with a marker.
 */
export const authLogArgumentSchema = z
  .union([
    z.number(),
    z.boolean(),
    z.null(),
    authLogErrorSchema,
    z.object({
      code: safeLogCodeSchema,
      status: safeLogCodeSchema,
      statusCode: safeLogCodeSchema,
      error: authLogErrorSchema.optional().catch(undefined),
    }),
  ])
  .catch(() => "[REDACTED]" as const);

export function getRedactedPath(request: Request) {
  const { pathname } = new URL(request.url);

  if (pathname.startsWith("/api/auth/reset-password/")) {
    return "/api/auth/reset-password/:token";
  }

  if (pathname.startsWith("/api/og/party/")) {
    return "/api/og/party/:partyId";
  }

  if (pathname.startsWith("/party/")) {
    const segments = pathname.split("/");

    if (segments[2]) {
      segments[2] = ":partyId";
    }

    return segments.join("/");
  }

  return pathname;
}
