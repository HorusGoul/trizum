import { getTelemetryId, sentryTelemetryIntegration } from "./telemetry.ts";
import * as Sentry from "@sentry/react";
import { getSentrySink } from "@logtape/sentry";
import { sentryDocumentIdRedaction, sentryLoggerConfig } from "@trizum/logging/sentry";
import { configurePwaLogging } from "./log.ts";

const isProduction = import.meta.env.MODE === "production";
const shouldInitializeSentry = isProduction && import.meta.env.VITE_APP_DISABLE_SENTRY !== "true";

if (shouldInitializeSentry) {
  Sentry.init({
    ...sentryDocumentIdRedaction,
    dsn: "https://379ed68929ca4667e3466293189544a6@o524893.ingest.us.sentry.io/4510504067268608",
    integrations: [
      // eslint-disable-next-line import/namespace
      Sentry.browserTracingIntegration(),
      // eslint-disable-next-line import/namespace
      Sentry.browserProfilingIntegration(),
      ...sentryDocumentIdRedaction.integrations,
      sentryTelemetryIntegration,
    ],
    tracesSampleRate: 1,
    profileSessionSampleRate: 1,
    profileLifecycle: "trace",
    tracePropagationTargets: ["localhost", /trizum\.app/],
    environment: import.meta.env.MODE,
    enableLogs: true,
  });

  configurePwaLogging({
    getContext: () => ({ telemetryId: getTelemetryId() }),
    lowestLevel: "info",
    extraSinks: {
      sentry: getSentrySink(),
    },
    extraLoggers: [sentryLoggerConfig],
  });
} else {
  configurePwaLogging({
    getContext: () => ({ telemetryId: getTelemetryId() }),
    lowestLevel: isProduction ? "info" : "debug",
  });
}
