import {
  configureSync,
  getConfig,
  getConsoleSink,
  getLogger,
  jsonLinesFormatter,
  type ContextLocalStorage,
  type LogLevel,
  type LogRecord,
  type Logger,
  type LoggerConfig,
  type Sink,
} from "@logtape/logtape";
import { withDocumentIdRedaction } from "./redaction.js";

export type TrizumSurface = string;

export type TrizumCategory<TSurface extends string = TrizumSurface> = [
  "trizum",
  TSurface,
  ...string[],
];

export type TrizumSinkId<TSinkId extends string = never> = "console" | TSinkId;

export type TrizumLoggerConfig<TSinkId extends string = never> = LoggerConfig<
  TrizumSinkId<TSinkId>,
  never
>;

export interface ConfigureTrizumLoggingOptions<TSinkId extends string = never> {
  surface: TrizumSurface;
  lowestLevel?: LogLevel | null;
  consoleFormat?: "default" | "json";
  extraSinks?: Record<TSinkId, Sink>;
  extraLoggers?: TrizumLoggerConfig<TSinkId>[];
  surfaceSinks?: readonly TrizumSinkId<TSinkId>[];
  contextLocalStorage?: ContextLocalStorage<LogRecord["properties"]>;
  /** Runtime-owned context, read for each record before document-ID redaction. */
  getContext?: () => LogRecord["properties"];
  metaLowestLevel?: LogLevel | null;
  reset?: boolean;
}

export function getTrizumCategory<TSurface extends string>(
  surface: TSurface,
  ...scope: string[]
): TrizumCategory<TSurface> {
  return ["trizum", surface, ...scope];
}

export function getTrizumLogger<TSurface extends string>(
  surface: TSurface,
  ...scope: string[]
): Logger {
  return getLogger(getTrizumCategory(surface, ...scope));
}

// SAFETY: Only the console and supplied TSinkId keys were inserted into this local registry.
export function configureTrizumLogging<TSinkId extends string = never>({
  surface,
  lowestLevel = "info",
  consoleFormat = "default",
  extraSinks,
  extraLoggers = [],
  surfaceSinks = ["console"],
  contextLocalStorage,
  getContext,
  metaLowestLevel = "warning",
  reset = false,
}: ConfigureTrizumLoggingOptions<TSinkId>): void {
  if (getConfig() != null && !reset) {
    return;
  }

  // SAFETY: The registry contains the built-in console sink plus every caller-supplied TSinkId sink; Object.keys erases that key union.
  const sinks = {
    console: getConsoleSink({
      formatter: consoleFormat === "json" ? jsonLinesFormatter : undefined,
    }),
    ...(extraSinks ?? {}),
  } as Record<TrizumSinkId<TSinkId>, Sink>;

  for (const id of Object.keys(sinks) as TrizumSinkId<TSinkId>[]) {
    sinks[id] = withDocumentIdRedaction(sinks[id], getContext);
  }

  configureSync({
    sinks,
    loggers: [
      ...extraLoggers,
      {
        category: getTrizumCategory(surface),
        lowestLevel,
        sinks: [...surfaceSinks],
      },
      {
        category: ["logtape", "meta"],
        lowestLevel: metaLowestLevel,
        parentSinks: "override",
        sinks: ["console"],
      },
    ],
    contextLocalStorage,
    reset,
  });
}

export type { Logger, LogRecord } from "@logtape/logtape";
