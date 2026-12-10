import { AsyncLocalStorage } from "node:async_hooks";
import { FlagshipServerProvider } from "@cloudflare/flagship/server";
import {
  ErrorCode,
  OpenFeature,
  StandardResolutionReasons,
  type Client,
  type EvaluationContext,
  type EvaluationDetails,
  type FlagValue,
  type JsonValue,
  type Logger,
  type Provider,
  type ResolutionDetails,
} from "@openfeature/server-sdk";
import { z } from "zod";
import { featureFlagErrorCodeSchema } from "../src/lib/api/featureFlagsContract";
import {
  parseFeatureFlagValue,
  type FeatureFlagDefinition,
  type FeatureFlagKey,
  type FeatureFlagRegistry,
  type FeatureFlagValue,
} from "../src/lib/featureFlags/registry";
import { getLogger } from "../src/lib/log.js";

const logger = getLogger("api", "featureFlags");

export { serverFeatureFlags } from "../src/lib/featureFlags/serverFlags";

/**
 * trizum's flag context is flat primitive attributes by design: the Worker
 * builds every attribute itself, so targeting rules only ever see a small,
 * documented set of values.
 */
export type FeatureFlagEvaluationContext = FlagshipEvaluationContext;

export interface FeatureFlagResult<Value> {
  value: Value;
  variant?: string;
  reason?: string;
  /** Set when evaluation failed and `value` is the registry default. */
  errorCode?: ErrorCode;
}

export type FeatureFlagResults<Registry extends FeatureFlagRegistry> = {
  [Key in FeatureFlagKey<Registry>]: FeatureFlagResult<FeatureFlagValue<Registry[Key]>>;
};

export interface FeatureFlagEvaluator {
  evaluate<Definition extends FeatureFlagDefinition>(
    key: string,
    definition: Definition,
    context: FeatureFlagEvaluationContext,
  ): Promise<FeatureFlagResult<FeatureFlagValue<Definition>>>;
  evaluateAll<Registry extends FeatureFlagRegistry>(
    registry: Registry,
    context: FeatureFlagEvaluationContext,
  ): Promise<FeatureFlagResults<Registry>>;
}

export type CreateFlagshipProvider = (binding: Flagship) => Provider;

/**
 * Creates an evaluator for one request's `env.FLAGS`. A missing binding, a
 * binding error, or a value of the wrong type resolves to the registry default.
 */
export function createFeatureFlagEvaluator(
  binding: Flagship | undefined,
  {
    createProvider = (flags) => new DisabledVariationProvider(flags),
  }: { createProvider?: CreateFlagshipProvider } = {},
): FeatureFlagEvaluator {
  const provider = binding ? createProvider(binding) : undefined;

  async function evaluate<Definition extends FeatureFlagDefinition>(
    key: string,
    definition: Definition,
    context: FeatureFlagEvaluationContext,
  ): Promise<FeatureFlagResult<FeatureFlagValue<Definition>>> {
    // SAFETY: Registry defaults are declared with their definition's type.
    const defaultValue = definition.defaultValue as FeatureFlagValue<Definition>;

    if (!provider) {
      return { value: defaultValue, reason: StandardResolutionReasons.DEFAULT };
    }

    try {
      // OpenFeature reports provider failures in the details instead of throwing.
      const details = await requestProviders.run(provider, () =>
        evaluateDetails(getOpenFeatureClient(), key, definition, context),
      );

      // Validation runs here too: a schema that throws fails this flag, never its siblings.
      return toResult(key, definition, defaultValue, details);
    } catch {
      logger.warning("Feature flag evaluation failed", {
        errorCode: ErrorCode.GENERAL,
        flagKey: key,
      });

      return fallback(defaultValue, ErrorCode.GENERAL);
    }
  }

  return {
    evaluate,
    async evaluateAll(registry, context) {
      const entries = await Promise.all(
        Object.entries(registry).map(
          async ([key, definition]) => [key, await evaluate(key, definition, context)] as const,
        ),
      );

      // SAFETY: Each registry key was evaluated with its own definition above.
      return Object.fromEntries(entries) as FeatureFlagResults<typeof registry>;
    },
  };
}

/**
 * `FlagshipServerProvider` answers a disabled flag with the caller's default,
 * dropping the `default_variation` the binding resolved. A kill switch must
 * serve its configured off value, so this keeps the binding's value and
 * variant; `toResult` still validates them like any other value.
 */
class DisabledVariationProvider implements Provider {
  readonly metadata = { name: "trizum Flagship with disabled variations" };
  readonly runsOn = "server";

  constructor(private readonly binding: Flagship) {}

  resolveBooleanEvaluation(
    flagKey: string,
    defaultValue: boolean,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return this.resolve((provider) =>
      provider.resolveBooleanEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  resolveStringEvaluation(
    flagKey: string,
    defaultValue: string,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return this.resolve((provider) =>
      provider.resolveStringEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  resolveNumberEvaluation(
    flagKey: string,
    defaultValue: number,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return this.resolve((provider) =>
      provider.resolveNumberEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  resolveObjectEvaluation<T extends JsonValue>(
    flagKey: string,
    defaultValue: T,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return this.resolve((provider) =>
      provider.resolveObjectEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  /**
   * Each evaluation records into its own binding wrapper and provider, so
   * concurrent evaluations on one binding never see each other's details.
   */
  private async resolve<Value>(
    evaluate: (provider: Provider) => Promise<ResolutionDetails<Value>>,
  ): Promise<ResolutionDetails<Value>> {
    let disabled: FlagshipEvaluationDetails<unknown> | undefined;

    const binding = recordDisabledDetails(this.binding, (details) => {
      disabled = details;
    });

    const resolution = await evaluate(new FlagshipServerProvider({ binding }));

    if (
      resolution.reason !== DISABLED_REASON ||
      resolution.errorCode !== undefined ||
      disabled?.value === undefined
    ) {
      return resolution;
    }

    // SAFETY: `toResult` validates the disabled value against the flag's definition.
    const result: ResolutionDetails<Value> = { ...resolution, value: disabled.value as Value };

    if (disabled.variant !== undefined) result.variant = disabled.variant;

    return result;
  }
}

const DISABLED_REASON = StandardResolutionReasons.DISABLED;

function recordDisabledDetails(
  binding: Flagship,
  record: (details: FlagshipEvaluationDetails<unknown>) => void,
): Flagship {
  function observe<T>(details: FlagshipEvaluationDetails<T>) {
    if (details.reason === DISABLED_REASON && details.errorCode === undefined) record(details);

    return details;
  }

  return {
    get: (flagKey, defaultValue, context) => binding.get(flagKey, defaultValue, context),
    getBooleanValue: (flagKey, defaultValue, context) =>
      binding.getBooleanValue(flagKey, defaultValue, context),
    getStringValue: (flagKey, defaultValue, context) =>
      binding.getStringValue(flagKey, defaultValue, context),
    getNumberValue: (flagKey, defaultValue, context) =>
      binding.getNumberValue(flagKey, defaultValue, context),
    getObjectValue: (flagKey, defaultValue, context) =>
      binding.getObjectValue(flagKey, defaultValue, context),
    getBooleanDetails: async (flagKey, defaultValue, context) =>
      observe(await binding.getBooleanDetails(flagKey, defaultValue, context)),
    getStringDetails: async (flagKey, defaultValue, context) =>
      observe(await binding.getStringDetails(flagKey, defaultValue, context)),
    getNumberDetails: async (flagKey, defaultValue, context) =>
      observe(await binding.getNumberDetails(flagKey, defaultValue, context)),
    getObjectDetails: async (flagKey, defaultValue, context) =>
      observe(await binding.getObjectDetails(flagKey, defaultValue, context)),
  };
}

function toResult<Definition extends FeatureFlagDefinition>(
  key: string,
  definition: Definition,
  defaultValue: FeatureFlagValue<Definition>,
  details: EvaluationDetails<FlagValue>,
): FeatureFlagResult<FeatureFlagValue<Definition>> {
  // An `ERROR` reason without a code is still a failure, never a value to serve.
  if (details.errorCode || details.reason === StandardResolutionReasons.ERROR) {
    // Only OpenFeature's code, never its message: provider messages can echo targeting attributes.
    const parsedCode = featureFlagErrorCodeSchema.safeParse(details.errorCode);
    const errorCode = parsedCode.success ? parsedCode.data : ErrorCode.GENERAL;
    const properties = { errorCode, flagKey: key };

    // A flag not created in Flagship yet is expected while rolling one out.
    if (errorCode === ErrorCode.FLAG_NOT_FOUND) {
      logger.debug("Feature flag is not defined in Flagship", properties);
    } else {
      logger.warning("Feature flag evaluation failed", properties);
    }

    return fallback(defaultValue, errorCode);
  }

  const parsed = parseFeatureFlagValue(definition, details.value);

  if (!parsed.success) {
    logger.warning("Feature flag evaluation returned the wrong type", {
      expectedType: definition.type,
      flagKey: key,
    });

    return fallback(defaultValue, ErrorCode.TYPE_MISMATCH);
  }

  // Malformed metadata is contained to this flag, never the whole response.
  if (!evaluationMetadataSchema.safeParse(details).success) {
    logger.warning("Feature flag evaluation returned malformed details", { flagKey: key });

    return fallback(defaultValue, ErrorCode.PARSE_ERROR);
  }

  const result: FeatureFlagResult<FeatureFlagValue<Definition>> = { value: parsed.value };

  if (details.variant !== undefined) result.variant = details.variant;

  if (details.reason !== undefined) result.reason = details.reason;

  return result;
}

function fallback<Value>(value: Value, errorCode: ErrorCode): FeatureFlagResult<Value> {
  return { value, reason: StandardResolutionReasons.ERROR, errorCode };
}

/** The optional details OpenFeature passes through from the binding unchecked. */
const evaluationMetadataSchema = z.object({
  variant: z.string().optional(),
  reason: z.string().optional(),
});

function evaluateDetails(
  client: Client,
  key: string,
  definition: FeatureFlagDefinition,
  context: EvaluationContext,
): Promise<EvaluationDetails<FlagValue>> {
  switch (definition.type) {
    case "boolean":
      return client.getBooleanDetails(key, definition.defaultValue, context);
    case "string":
      return client.getStringDetails(key, definition.defaultValue, context);
    case "number":
      return client.getNumberDetails(key, definition.defaultValue, context);
    case "object":
      // SAFETY: Object defaults are JSON literals declared in the registry.
      return client.getObjectDetails(key, definition.defaultValue as JsonValue, context);
  }
}

/**
 * OpenFeature keeps providers in an isolate-wide singleton, which concurrent
 * requests share. One provider is registered under its own domain for good,
 * and it delegates to the provider of the request running the evaluation, so
 * one request's binding never serves another request's flags.
 */
const requestProviders = new AsyncLocalStorage<Provider>();

const OPEN_FEATURE_DOMAIN = "trizum.worker.flagship";

class RequestScopedProvider implements Provider {
  readonly metadata = { name: "trizum request-scoped Flagship" };
  readonly runsOn = "server";

  resolveBooleanEvaluation(
    flagKey: string,
    defaultValue: boolean,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return resolveWithRequestProvider(defaultValue, (provider) =>
      provider.resolveBooleanEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  resolveStringEvaluation(
    flagKey: string,
    defaultValue: string,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return resolveWithRequestProvider(defaultValue, (provider) =>
      provider.resolveStringEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  resolveNumberEvaluation(
    flagKey: string,
    defaultValue: number,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return resolveWithRequestProvider(defaultValue, (provider) =>
      provider.resolveNumberEvaluation(flagKey, defaultValue, context, logger),
    );
  }

  resolveObjectEvaluation<T extends JsonValue>(
    flagKey: string,
    defaultValue: T,
    context: EvaluationContext,
    logger: Logger,
  ) {
    return resolveWithRequestProvider(defaultValue, (provider) =>
      provider.resolveObjectEvaluation(flagKey, defaultValue, context, logger),
    );
  }
}

async function resolveWithRequestProvider<Value>(
  defaultValue: Value,
  resolve: (provider: Provider) => Promise<ResolutionDetails<Value>>,
): Promise<ResolutionDetails<Value>> {
  const provider = requestProviders.getStore();

  if (!provider) {
    return {
      value: defaultValue,
      reason: StandardResolutionReasons.ERROR,
      errorCode: ErrorCode.PROVIDER_NOT_READY,
    };
  }

  return resolve(provider);
}

const requestScopedProvider = new RequestScopedProvider();

/** Routes OpenFeature's own messages to LogTape at debug level, without their arguments. */
function logOpenFeatureMessage(message: string) {
  logger.debug("OpenFeature: {message}", { message });
}

const openFeatureLogger: Logger = {
  debug: logOpenFeatureMessage,
  info: logOpenFeatureMessage,
  warn: logOpenFeatureMessage,
  error: logOpenFeatureMessage,
};

let openFeatureClient: Client | undefined;

function getOpenFeatureClient() {
  // A no-op when already registered; re-registers if something cleared the providers.
  OpenFeature.setProvider(OPEN_FEATURE_DOMAIN, requestScopedProvider);
  openFeatureClient ??= OpenFeature.getClient(OPEN_FEATURE_DOMAIN).setLogger(openFeatureLogger);

  return openFeatureClient;
}
