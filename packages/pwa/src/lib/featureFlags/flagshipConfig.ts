import { z } from "zod";
import {
  isSameFeatureFlagValue,
  parseFeatureFlagValue,
  type FeatureFlagDefinition,
  type FeatureFlagJson,
  type FeatureFlagRegistry,
  type FeatureFlagValueType,
} from "./registry.ts";

/*
 * The desired state of every Flagship flag, as data. It is validated here
 * against the code registries and Flagship's own rules, so a mistake fails
 * `vp run test` and the sync before anything reaches Cloudflare. Nothing in
 * this module talks to Cloudflare: the sync script, or any other tool that
 * applies the state, reads `buildDesiredFlagshipFlags(...)`.
 */

/**
 * Condition operators Flagship accepts, as its REST API and Miniflare's local
 * Flagship validate them.
 */
export const FLAGSHIP_OPERATORS = [
  "equals",
  "not_equals",
  "greater_than",
  "less_than",
  "greater_than_or_equals",
  "less_than_or_equals",
  "contains",
  "starts_with",
  "ends_with",
  "in",
  "not_in",
  "has",
  "not_has",
] as const;

export type FlagshipOperator = (typeof FLAGSHIP_OPERATORS)[number];

/** How deeply Flagship lets `AND`/`OR` conditions nest. */
const MAX_CONDITION_DEPTH = 5;

/** Flagship's limit on a condition or rollout attribute name. */
const MAX_ATTRIBUTE_LENGTH = 64;

/** Flagship's limit on a string a condition compares, alone or inside an `in`/`not_in` list. */
export const MAX_CONDITION_STRING_LENGTH = 256;

/** Flagship's limit on one variation value, serialized as UTF-8 JSON. */
export const MAX_VARIATION_VALUE_BYTES = 10 * 1024;

/** Flagship's limits on a flag's metadata. */
export const MAX_METADATA_ENTRIES = 32;
export const MAX_METADATA_KEY_LENGTH = 64;
export const MAX_METADATA_BYTES = 2048;

/**
 * Names Flagship rejects as metadata keys, and this sync as variation names:
 * as object keys they can change an object's prototype instead of holding a value.
 */
export const RESERVED_FLAGSHIP_NAMES: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

/** A variation name or metadata key: non-empty and never a reserved name. */
export const flagshipNameSchema = z
  .string()
  .min(1, { message: "Names can't be empty" })
  .refine((name) => !RESERVED_FLAGSHIP_NAMES.has(name), {
    message: `Names can't be ${[...RESERVED_FLAGSHIP_NAMES].join(", ")}`,
  });

/** Flagship variation names: 1-64 letters, digits, hyphens, or underscores. */
const flagshipVariationNamePattern = /^[a-zA-Z0-9_-]{1,64}$/;

/** A variation name: Flagship's grammar, and never a reserved name. */
export const flagshipVariationNameSchema = z
  .string()
  .regex(flagshipVariationNamePattern, {
    message: "Variation names are 1-64 letters, digits, hyphens, or underscores",
  })
  .refine((name) => !RESERVED_FLAGSHIP_NAMES.has(name), {
    message: `Variation names can't be ${[...RESERVED_FLAGSHIP_NAMES].join(", ")}`,
  });

/**
 * Whether `value`, or any object or array nested in it, has a reserved name
 * among an object's own keys. Objects without a prototype count too, which
 * `instanceof Object` would miss.
 */
export function hasReservedKeyDeep(value: FeatureFlagJson | FlagshipRuleInput): boolean {
  if (value === null || Object(value) !== value) return false;

  return Object.entries(value).some(
    ([name, child]) => RESERVED_FLAGSHIP_NAMES.has(name) || hasReservedKeyDeep(child),
  );
}

/**
 * `schema`, after rejecting a value with a reserved name among the own keys of
 * it or of any object nested in it. Checked on the raw value, because a Zod
 * record drops a `__proto__` key instead of failing.
 */
export function withoutReservedKeys<Schema extends z.ZodType>(schema: Schema) {
  return z
    .unknown()
    .refine(
      (value) => {
        // SAFETY: The walk only reads own keys of objects, which is safe on any
        // value; `schema` validates the value's shape next.
        const json = value as FeatureFlagJson;

        return !hasReservedKeyDeep(json);
      },
      { message: `Keys can't be ${[...RESERVED_FLAGSHIP_NAMES].join(", ")}, at any depth` },
    )
    .pipe(schema);
}

const flagshipAttributeSchema = z.string().min(1).max(MAX_ATTRIBUTE_LENGTH);

/** The UTF-8 size of a value serialized as JSON. */
export function jsonByteLength(value: FeatureFlagJson) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

/** A scalar a condition compares a context attribute with. */
export type FlagshipConditionScalar = string | number | boolean | null;

/**
 * Matches one context attribute. `in` and `not_in` take a list of scalars;
 * every other operator takes one scalar, and the comparisons a non-null one.
 */
export interface FlagshipAttributeCondition {
  readonly attribute: string;
  readonly operator: FlagshipOperator;
  readonly value: FlagshipConditionScalar | readonly FlagshipConditionScalar[];
}

/** Matches when all (`AND`) or any (`OR`) of its clauses match. */
export interface FlagshipLogicalCondition {
  readonly logical_operator: "AND" | "OR";
  readonly clauses: readonly FlagshipCondition[];
}

export type FlagshipCondition = FlagshipAttributeCondition | FlagshipLogicalCondition;

/**
 * Serves the rule to a share of the matching contexts, bucketed by
 * `attribute` (the targeting key when omitted).
 */
export interface FlagshipRollout {
  readonly percentage: number;
  readonly attribute?: string;
}

/**
 * A targeting rule. Rules run in ascending `priority`, and the first one whose
 * conditions all match serves its variation. A rule without a priority takes
 * the lowest one no other rule uses, starting at 1.
 */
export interface FlagshipRuleInput<Variation extends string = string> {
  readonly priority?: number;
  readonly conditions: readonly FlagshipCondition[];
  readonly serve_variation: Variation;
  readonly rollout?: FlagshipRollout;
}

export interface FlagshipRule extends FlagshipRuleInput {
  readonly priority: number;
}

const tooLongConditionStringSchema = z.string().min(MAX_CONDITION_STRING_LENGTH + 1);

const LIST_OPERATORS: ReadonlySet<FlagshipOperator> = new Set(["in", "not_in"]);

const COMPARISON_OPERATORS: ReadonlySet<FlagshipOperator> = new Set([
  "greater_than",
  "less_than",
  "greater_than_or_equals",
  "less_than_or_equals",
]);

const flagshipConditionScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** The exact ISO-8601 datetime format Flagship's ordering operators parse. */
const flagshipIsoDateTimePattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const flagshipComparisonOperandSchema = z.union([
  z.number().refine(Number.isFinite),
  z
    .string()
    .refine(
      (value) =>
        (flagshipIsoDateTimePattern.test(value) && !Number.isNaN(Date.parse(value))) ||
        (value.trim() !== "" && Number.isFinite(Number(value))),
    ),
]);

// Flagship never matches an operand of the wrong shape, so a rule with one would silently serve nobody.
const flagshipAttributeConditionSchema = z
  .strictObject({
    attribute: flagshipAttributeSchema,
    operator: z.enum(FLAGSHIP_OPERATORS),
    value: z.union([flagshipConditionScalarSchema, z.array(flagshipConditionScalarSchema)]),
  })
  .refine(
    (condition) => LIST_OPERATORS.has(condition.operator) === Array.isArray(condition.value),
    {
      message: "`in` and `not_in` conditions need a list of scalars, and other operators a scalar",
    },
  )
  .refine(
    (condition) =>
      !COMPARISON_OPERATORS.has(condition.operator) ||
      flagshipComparisonOperandSchema.safeParse(condition.value).success,
    {
      message: "Comparison conditions need a finite number, numeric string, or ISO-8601 datetime",
    },
  )
  .refine(
    (condition) =>
      (Array.isArray(condition.value) ? condition.value : [condition.value]).every(
        (value) => !tooLongConditionStringSchema.safeParse(value).success,
      ),
    {
      message: `Condition strings, alone or in a list, have at most ${MAX_CONDITION_STRING_LENGTH} characters`,
    },
  );

export const flagshipConditionSchema: z.ZodType<FlagshipCondition> = z.lazy(() =>
  z.union([
    flagshipAttributeConditionSchema,
    z.strictObject({
      logical_operator: z.enum(["AND", "OR"]),
      clauses: z.array(flagshipConditionSchema).min(1),
    }),
  ]),
);

export const flagshipRolloutSchema = z.strictObject({
  percentage: z
    .number()
    .min(0)
    .max(100)
    .refine((percentage) => Math.abs(percentage * 100 - Math.round(percentage * 100)) <= 1e-9, {
      message: "Rollout percentages have at most two decimals",
    }),
  attribute: flagshipAttributeSchema.optional(),
});

export const flagshipRuleInputSchema = z.strictObject({
  priority: z.number().int().min(1).optional(),
  conditions: z.array(flagshipConditionSchema),
  serve_variation: z.string().min(1),
  rollout: flagshipRolloutSchema.optional(),
});

/** A flag's state in Flagship, exactly as its REST API takes it. */
export interface FlagshipFlagState {
  readonly enabled: boolean;
  readonly default_variation: string;
  readonly variations: Readonly<Record<string, FeatureFlagJson>>;
  readonly rules: readonly FlagshipRule[];
}

/** The scope a flag is evaluated in: the client registry or the server one. */
export type FeatureFlagScope = "client" | "server";

export type FeatureFlagRegistries = Readonly<Record<FeatureFlagScope, FeatureFlagRegistry>>;

type RegistryDefinitions<Registries extends FeatureFlagRegistries> = {
  [Scope in FeatureFlagScope]: Registries[Scope];
}[FeatureFlagScope];

type RegistryKey<Registries extends FeatureFlagRegistries> = {
  [Scope in FeatureFlagScope]: Extract<keyof Registries[Scope], string>;
}[FeatureFlagScope];

type DefinitionOf<Registries extends FeatureFlagRegistries, Key extends string> =
  RegistryDefinitions<Registries> extends infer Registry
    ? Registry extends FeatureFlagRegistry
      ? Key extends keyof Registry
        ? Registry[Key]
        : never
      : never
    : never;

/**
 * A variation value for a definition: its scalar type, or for an object flag
 * its schema's input, which the sync checks with the schema.
 */
type VariationValue<Definition> = Definition extends {
  type: "object";
  schema: infer Schema extends z.ZodType;
}
  ? z.input<Schema>
  : Definition extends { type: "boolean" }
    ? boolean
    : Definition extends { type: "number" }
      ? number
      : Definition extends { type: "string" }
        ? string
        : never;

/** The variations a flag gets when its state doesn't list any. */
type DerivedVariation<Definition> = Definition extends { type: "boolean" }
  ? "on" | "off"
  : "default";

/**
 * A flag's state override. Every field is optional: what's left out keeps its
 * derived default (see `defineFlagshipFlagStates`).
 */
export interface FlagshipFlagStateOverride<
  Value = FeatureFlagJson,
  Variation extends string = string,
> {
  /** `false` serves `default_variation` to everyone and skips the rules. */
  readonly enabled?: boolean;
  readonly variations?: Readonly<Record<Variation, Value>>;
  readonly default_variation?: Variation;
  readonly rules?: readonly FlagshipRuleInput<Variation>[];
}

type FlagshipFlagStateOverrides<Registries extends FeatureFlagRegistries> = {
  readonly [Key in RegistryKey<Registries>]?: FlagshipFlagStateOverride<
    VariationValue<DefinitionOf<Registries, Key>>
  >;
};

/** Requires `default_variation` and every rule to name one of the flag's variations. */
type CheckedVariationNames<
  Registries extends FeatureFlagRegistries,
  Overrides extends FlagshipFlagStateOverrides<Registries>,
> = {
  readonly [Key in keyof Overrides]: Key extends RegistryKey<Registries>
    ? Overrides[Key] extends { readonly variations: infer Variations }
      ? FlagshipFlagStateOverride<
          VariationValue<DefinitionOf<Registries, Key>>,
          Extract<keyof Variations, string>
        >
      : FlagshipFlagStateOverride<
          VariationValue<DefinitionOf<Registries, Key>>,
          DerivedVariation<DefinitionOf<Registries, Key>>
        >
    : never;
};

/** Validated flag states, keyed by flag key. */
export type FlagshipFlagStates = Readonly<Record<string, FlagshipFlagState>>;

/**
 * Builds the desired Flagship state of every flag in `registries`, and checks
 * each override against its flag's definition and Flagship's rules. Throws on
 * the first problem it finds.
 *
 * A flag without an override is created enabled with no rules, serving its
 * registry default:
 *
 * - `boolean`: variations `{ off: false, on: true }`, defaulting to `on` or `off`.
 * - `string`, `number`, `object`: one variation, `{ default: defaultValue }`.
 *
 * Overrides may name only registry keys, their variation values must match the
 * flag's type (object values must pass its schema), and `default_variation`
 * and each rule's `serve_variation` must name one of its variations.
 */
export function defineFlagshipFlagStates<
  Registries extends FeatureFlagRegistries,
  const Overrides extends FlagshipFlagStateOverrides<Registries>,
>(
  registries: Registries,
  overrides: Overrides & CheckedVariationNames<Registries, Overrides>,
): FlagshipFlagStates {
  const definitions = collectFeatureFlagDefinitions(registries);
  // SAFETY: Each value is an override object that `FlagshipFlagStateOverrides` typed above.
  const overrideEntries = Object.entries(overrides) as [string, FlagshipFlagStateOverride][];

  for (const [key] of overrideEntries) {
    if (!definitions.has(key)) {
      throw new Error(
        `Flagship state for "${key}" names no flag in clientFeatureFlags or serverFeatureFlags`,
      );
    }
  }

  const overridesByKey = new Map(overrideEntries);

  return Object.fromEntries(
    [...definitions].map(([key, { definition }]) => [
      key,
      resolveFlagState(key, definition, overridesByKey.get(key)),
    ]),
  );
}

interface CollectedDefinition {
  readonly scope: FeatureFlagScope;
  readonly definition: FeatureFlagDefinition;
}

/** Every flag across `registries`, rejecting a key defined in both. */
export function collectFeatureFlagDefinitions(
  registries: FeatureFlagRegistries,
): ReadonlyMap<string, CollectedDefinition> {
  const definitions = new Map<string, CollectedDefinition>();

  for (const scope of ["client", "server"] as const) {
    for (const [key, definition] of Object.entries(registries[scope])) {
      const existing = definitions.get(key);

      if (existing) {
        throw new Error(
          `Feature flag "${key}" is defined in both the ${existing.scope} and the ${scope} registry`,
        );
      }

      definitions.set(key, { scope, definition });
    }
  }

  return definitions;
}

function resolveFlagState(
  key: string,
  definition: FeatureFlagDefinition,
  override: FlagshipFlagStateOverride | undefined,
): FlagshipFlagState {
  const derived = deriveFlagState(definition);
  const variations = override?.variations ?? derived.variations;
  const defaultVariation = override?.default_variation ?? derived.default_variation;

  assertVariationLimits(key, variations);

  for (const [name, value] of Object.entries(variations)) {
    if (!isValidVariationValue(definition, value)) {
      throw new Error(
        `Variation "${name}" of flag "${key}" is not a valid ${definition.type} value for its definition`,
      );
    }
  }

  assertVariationExists(key, variations, defaultVariation, "Default variation");

  const rules = finalizeRules(key, override?.rules ?? []);

  for (const rule of rules) {
    assertVariationExists(
      key,
      variations,
      rule.serve_variation,
      `Rule ${rule.priority}'s serve_variation`,
    );
  }

  return {
    enabled: override?.enabled ?? derived.enabled,
    default_variation: defaultVariation,
    variations,
    rules,
  };
}

function deriveFlagState(definition: FeatureFlagDefinition): FlagshipFlagState {
  if (definition.type === "boolean") {
    return {
      enabled: true,
      default_variation: definition.defaultValue ? "on" : "off",
      variations: { off: false, on: true },
      rules: [],
    };
  }

  return {
    enabled: true,
    default_variation: "default",
    variations: { default: definition.defaultValue },
    rules: [],
  };
}

/**
 * A scalar must have the definition's type. An object must be one the schema
 * accepts and serves unchanged, so the value Flagship stores is the value the
 * app reads; a schema that would rewrite it, through `.default()` for example,
 * fails here instead of silently differing.
 */
function isValidVariationValue(definition: FeatureFlagDefinition, value: FeatureFlagJson) {
  const parsed = parseFeatureFlagValue(definition, value);

  return parsed.success && isSameFeatureFlagValue(parsed.value, value);
}

/** Flagship's limits on variation names and sizes, which hold for every flag type. */
function assertVariationLimits(key: string, variations: Readonly<Record<string, FeatureFlagJson>>) {
  const names = Object.keys(variations);

  if (names.length === 0) {
    throw new Error(`Flagship state for "${key}" needs at least one variation`);
  }

  for (const name of names) {
    if (!flagshipVariationNameSchema.safeParse(name).success) {
      throw new Error(
        `Flag "${key}" has a variation named "${name}": variation names are 1-64 letters, digits, hyphens, or underscores, and not ${[...RESERVED_FLAGSHIP_NAMES].join(", ")}`,
      );
    }

    if (hasReservedKeyDeep(variations[name])) {
      throw new Error(
        `Variation "${name}" of flag "${key}" has a reserved key (${[...RESERVED_FLAGSHIP_NAMES].join(", ")}) in its value`,
      );
    }

    if (jsonByteLength(variations[name]) > MAX_VARIATION_VALUE_BYTES) {
      throw new Error(
        `Variation "${name}" of flag "${key}" is larger than ${MAX_VARIATION_VALUE_BYTES} bytes as JSON`,
      );
    }
  }
}

function assertVariationExists(
  key: string,
  variations: Readonly<Record<string, FeatureFlagJson>>,
  name: string,
  label: string,
) {
  if (!Object.hasOwn(variations, name)) {
    throw new Error(
      `${label} "${name}" of flag "${key}" is not one of its variations: ${Object.keys(variations).join(", ")}`,
    );
  }
}

/**
 * Validates rules against Flagship's schema and gives each rule without a
 * priority the lowest unused one, the way Wrangler does.
 */
function finalizeRules(key: string, rules: readonly FlagshipRuleInput[]): FlagshipRule[] {
  const parsed = rules.map((rule, index) => {
    // Checked on the raw rule: Zod's records drop a `__proto__` key instead of failing.
    if (hasReservedKeyDeep(rule)) {
      throw new Error(
        `Rule ${index + 1} of flag "${key}" has a reserved key (${[...RESERVED_FLAGSHIP_NAMES].join(", ")}) at some depth`,
      );
    }

    const result = flagshipRuleInputSchema.safeParse(rule);

    if (!result.success) {
      throw new Error(
        `Rule ${index + 1} of flag "${key}" is not a valid Flagship rule: ${z.prettifyError(result.error)}`,
      );
    }

    for (const condition of result.data.conditions) {
      assertConditionDepth(key, condition, MAX_CONDITION_DEPTH);
    }

    return result.data;
  });

  const used = new Set<number>();

  for (const rule of parsed) {
    if (rule.priority === undefined) continue;

    if (used.has(rule.priority)) {
      throw new Error(`Flag "${key}" has more than one rule with priority ${rule.priority}`);
    }

    used.add(rule.priority);
  }

  let next = 1;

  const finalized = parsed.map((rule): FlagshipRule => {
    if (rule.priority !== undefined) return { ...rule, priority: rule.priority };

    while (used.has(next)) next++;
    used.add(next);

    return { ...rule, priority: next };
  });

  // Flagship rejects a rule that can never match because a catch-all runs first.
  let seenCatchAll = false;

  for (const rule of finalized.toSorted((left, right) => left.priority - right.priority)) {
    if (seenCatchAll) {
      throw new Error(
        `Flag "${key}" has rule ${rule.priority} after a rule that matches everyone, so it never runs`,
      );
    }

    seenCatchAll =
      rule.conditions.length === 0 &&
      (rule.rollout === undefined || rule.rollout.percentage === 100);
  }

  return finalized;
}

function assertConditionDepth(key: string, condition: FlagshipCondition, depth: number) {
  if (!("logical_operator" in condition)) return;

  if (depth === 0) {
    throw new Error(`Flag "${key}" nests conditions more than ${MAX_CONDITION_DEPTH} levels deep`);
  }

  for (const clause of condition.clauses) assertConditionDepth(key, clause, depth - 1);
}

/** Flagship metadata the sync owns. Other metadata keys on a flag are left alone. */
export const FLAGSHIP_MANAGED_BY = "trizum-flagship-sync";

export type FlagshipManagedMetadata = {
  readonly managedBy: typeof FLAGSHIP_MANAGED_BY;
  readonly scope: FeatureFlagScope;
};

/**
 * Checks metadata against Flagship's limits: at most 32 entries, keys of 1-64
 * characters that aren't reserved names, and 2,048 bytes as JSON.
 */
export function assertValidFlagshipMetadata(
  key: string,
  metadata: Readonly<Record<string, string | number | boolean>>,
) {
  const names = Object.keys(metadata);

  if (names.length > MAX_METADATA_ENTRIES) {
    throw new Error(`Flag "${key}" metadata has more than ${MAX_METADATA_ENTRIES} entries`);
  }

  for (const name of names) {
    if (!flagshipNameSchema.safeParse(name).success || name.length > MAX_METADATA_KEY_LENGTH) {
      throw new Error(
        `Flag "${key}" has an invalid metadata key "${name}": use 1-${MAX_METADATA_KEY_LENGTH} characters, not ${[...RESERVED_FLAGSHIP_NAMES].join(", ")}`,
      );
    }
  }

  if (jsonByteLength(metadata) > MAX_METADATA_BYTES) {
    throw new Error(`Flag "${key}" metadata is larger than ${MAX_METADATA_BYTES} bytes as JSON`);
  }
}

/** One flag as it should exist in Flagship, ready to send to its REST API. */
export interface DesiredFlagshipFlag extends FlagshipFlagState {
  readonly key: string;
  readonly description: string;
  readonly type: FeatureFlagValueType;
  readonly metadata: FlagshipManagedMetadata;
}

/** Flagship keys: 1-64 letters, digits, hyphens, or underscores. */
const flagshipFlagKeyPattern = /^[a-zA-Z0-9_-]{1,64}$/;

/** Flagship's limit on a flag description. */
const MAX_DESCRIPTION_LENGTH = 512;

/**
 * Every flag in `registries` with its state from `states`, in registry order.
 * This is the whole desired state: anything that applies it, the sync script
 * today or an infrastructure-as-code stack later, starts from this list.
 */
export function buildDesiredFlagshipFlags(
  registries: FeatureFlagRegistries,
  states: FlagshipFlagStates,
): DesiredFlagshipFlag[] {
  const definitions = collectFeatureFlagDefinitions(registries);

  for (const key of Object.keys(states)) {
    if (!definitions.has(key)) {
      throw new Error(`Flagship state for "${key}" names no flag in the registries`);
    }
  }

  return [...definitions].map(([key, { scope, definition }]) => {
    if (!flagshipFlagKeyPattern.test(key)) {
      throw new Error(
        `Feature flag "${key}" can't be a Flagship key: use 1-64 letters, digits, hyphens, or underscores`,
      );
    }

    if (definition.description.length > MAX_DESCRIPTION_LENGTH) {
      throw new Error(
        `The description of feature flag "${key}" is longer than ${MAX_DESCRIPTION_LENGTH} characters`,
      );
    }

    const state = Object.hasOwn(states, key)
      ? states[key]
      : resolveFlagState(key, definition, undefined);

    const metadata: FlagshipManagedMetadata = { managedBy: FLAGSHIP_MANAGED_BY, scope };

    assertVariationLimits(key, state.variations);
    assertValidFlagshipMetadata(key, metadata);

    return {
      key,
      description: definition.description,
      type: definition.type,
      enabled: state.enabled,
      default_variation: state.default_variation,
      variations: state.variations,
      rules: state.rules,
      metadata,
    };
  });
}

/** The format `--export-desired` writes and `--desired-json` reads. */
const DESIRED_FLAGSHIP_FLAGS_VERSION = 1;

/** Variation values by registry type, as a desired-flags file may hold them. */
const desiredVariationValueSchemas = {
  boolean: z.boolean(),
  number: z.number(),
  string: z.string(),
  object: z.record(z.string(), z.json()),
} as const satisfies Record<FeatureFlagValueType, z.ZodType>;

const desiredFlagshipFlagSchema = z.strictObject({
  key: z.string().regex(flagshipFlagKeyPattern),
  description: z.string().max(MAX_DESCRIPTION_LENGTH),
  type: z.enum(["boolean", "number", "string", "object"]),
  enabled: z.boolean(),
  default_variation: z.string(),
  variations: withoutReservedKeys(z.record(flagshipVariationNameSchema, z.json())),
  rules: withoutReservedKeys(z.array(flagshipRuleInputSchema.required({ priority: true }))),
  metadata: z.strictObject({
    managedBy: z.literal(FLAGSHIP_MANAGED_BY),
    scope: z.enum(["client", "server"]),
  }),
});

const desiredFlagshipFlagsFileSchema = z.strictObject({
  version: z.literal(DESIRED_FLAGSHIP_FLAGS_VERSION),
  flags: z.array(desiredFlagshipFlagSchema),
});

/** Desired flags as a JSON document, for `parseDesiredFlagshipFlags` to read back. */
export function serializeDesiredFlagshipFlags(flags: readonly DesiredFlagshipFlag[]) {
  return `${JSON.stringify({ version: DESIRED_FLAGSHIP_FLAGS_VERSION, flags }, null, 2)}\n`;
}

/**
 * Reads desired flags written by `serializeDesiredFlagshipFlags`, possibly by
 * untrusted code, and validates them again against Flagship's rules: the shape
 * and limits of every field, each variation's type, existing default and served
 * variations, rule priorities and order, and unique keys. It can't check object
 * values against registry schemas, which only the code that wrote them has.
 */
export function parseDesiredFlagshipFlags(text: string): DesiredFlagshipFlag[] {
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Desired flags are not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const parsed = desiredFlagshipFlagsFileSchema.safeParse(json);

  if (!parsed.success) {
    throw new Error(`Desired flags are not valid: ${z.prettifyError(parsed.error)}`);
  }

  const seen = new Set<string>();

  return parsed.data.flags.map((flag): DesiredFlagshipFlag => {
    if (seen.has(flag.key)) throw new Error(`Feature flag "${flag.key}" is defined more than once`);

    seen.add(flag.key);
    assertVariationLimits(flag.key, flag.variations);

    const valueSchema = desiredVariationValueSchemas[flag.type];

    for (const [name, value] of Object.entries(flag.variations)) {
      if (!valueSchema.safeParse(value).success) {
        throw new Error(`Variation "${name}" of flag "${flag.key}" is not a ${flag.type} value`);
      }
    }

    assertVariationExists(flag.key, flag.variations, flag.default_variation, "Default variation");

    const rules = finalizeRules(flag.key, flag.rules);

    for (const rule of rules) {
      assertVariationExists(
        flag.key,
        flag.variations,
        rule.serve_variation,
        `Rule ${rule.priority}'s serve_variation`,
      );
    }

    assertValidFlagshipMetadata(flag.key, flag.metadata);

    return { ...flag, rules };
  });
}
