import { z } from "zod";
import type { FeatureFlagEvaluation } from "../api/featureFlagsContract";

export type FeatureFlagJson =
  | string
  | number
  | boolean
  | null
  | FeatureFlagJson[]
  | { [key: string]: FeatureFlagJson };

/** A flag value as evaluated or received, before its definition validates it. */
export type FeatureFlagWireValue = FeatureFlagJson | FeatureFlagEvaluation["value"];

/** A JSON object, the shape OpenFeature and Flagship call an `object` flag. */
export type FeatureFlagObjectValue = { [key: string]: FeatureFlagJson };

interface FeatureFlagScalarTypes {
  boolean: boolean;
  number: number;
  string: string;
}

export type FeatureFlagValueType = keyof FeatureFlagScalarTypes | "object";

type FeatureFlagScalarDefinition = {
  [Type in keyof FeatureFlagScalarTypes]: {
    readonly type: Type;
    readonly defaultValue: FeatureFlagScalarTypes[Type];
    readonly description: string;
  };
}[keyof FeatureFlagScalarTypes];

/**
 * A structured flag. Its `schema` validates every evaluated value, on the
 * Worker and in the app, so a value of the wrong shape falls back to the default.
 *
 * A flag's value is the schema's output, deeply frozen, so it is typed by
 * `z.output` and a `.default()` or `.catch()` is applied. That output is what
 * the Worker sends and the app caches, so it is parsed again on every hop: the
 * schema must be idempotent, returning the same JSON object for its own output.
 * A value whose output isn't JSON, or changes when parsed again, such as one
 * through `.transform((s) => s * 1000)`, is rejected like any other mismatch
 * instead of drifting between hops. Convert units where the value is read.
 * `defineFeatureFlags` checks that the default passes the same rules.
 */
export interface FeatureFlagObjectDefinition<
  Value extends FeatureFlagObjectValue = FeatureFlagObjectValue,
> {
  readonly type: "object";
  readonly schema: z.ZodType<Value, unknown>;
  readonly defaultValue: FeatureFlagObjectValue;
  readonly description: string;
}

/** One flag: its value type, the value used whenever evaluation is unavailable, and why it exists. */
export type FeatureFlagDefinition = FeatureFlagScalarDefinition | FeatureFlagObjectDefinition;

export type FeatureFlagRegistry = Readonly<Record<string, FeatureFlagDefinition>>;

export type FeatureFlagKey<Registry extends FeatureFlagRegistry> = Extract<keyof Registry, string>;

/**
 * The value type a registry entry resolves to. Object flags resolve to their
 * schema's output, the exact value served.
 */
export type FeatureFlagValue<Definition extends FeatureFlagDefinition> = Definition extends {
  type: "object";
  schema: infer Schema extends z.ZodType;
}
  ? z.output<Schema> extends FeatureFlagObjectValue
    ? z.output<Schema>
    : FeatureFlagObjectValue
  : Definition extends { type: infer Type extends keyof FeatureFlagScalarTypes }
    ? FeatureFlagScalarTypes[Type]
    : never;

const featureFlagObjectSchema = z.record(z.string(), z.json());

const featureFlagScalarSchemas = {
  boolean: z.boolean(),
  number: z.number().refine(Number.isFinite),
  string: z.string(),
} satisfies Record<keyof FeatureFlagScalarTypes, z.ZodType>;

/**
 * Object values this module already produced, per definition. Each is a deeply
 * frozen schema output, which the schema returns unchanged, so validating it
 * again, as a typed hook does with what a provider returns, skips the schema.
 */
const validatedObjectValues = new WeakMap<FeatureFlagObjectDefinition, WeakSet<object>>();

type CheckedObjectDefault<Definition extends FeatureFlagDefinition> = Definition extends {
  type: "object";
  schema: infer Schema extends z.ZodType;
}
  ? z.output<Schema> extends FeatureFlagObjectValue
    ? { readonly defaultValue: z.input<Schema> }
    : { readonly schema: "The schema output must be a JSON object" }
  : Definition;

/**
 * Requires each object flag's schema output to be a JSON object and its
 * default to be a schema input, which the registry stores parsed.
 */
type CheckedObjectDefaults<Registry extends FeatureFlagRegistry> = {
  readonly [Key in keyof Registry]: CheckedObjectDefault<Registry[Key]>;
};

type DefinedFeatureFlagDefinition<Definition extends FeatureFlagDefinition> = Definition extends {
  readonly type: "object";
  readonly schema: infer Schema extends z.ZodType<FeatureFlagObjectValue, unknown>;
  readonly description: infer Description extends string;
}
  ? {
      readonly type: "object";
      readonly schema: Schema;
      readonly defaultValue: z.output<Schema>;
      readonly description: Description;
    }
  : Definition;

/**
 * The registry type returned by `defineFeatureFlags`, with each object flag's
 * `defaultValue` typed as its parsed schema output rather than its raw input.
 */
export type DefinedFeatureFlags<Registry extends FeatureFlagRegistry> = {
  readonly [Key in keyof Registry]: DefinedFeatureFlagDefinition<Registry[Key]>;
};

/**
 * Keeps each entry's literal type so keys and values stay typed at every call
 * site. Object defaults are parsed like any evaluated value, so a default the
 * schema rejects, or whose output isn't idempotent, throws here, and replaced
 * with that frozen output, so a caller that mutates a flag value can't change
 * later reads.
 */
export function defineFeatureFlags<Registry extends FeatureFlagRegistry>(
  registry: Registry & CheckedObjectDefaults<Registry>,
): DefinedFeatureFlags<Registry> {
  const frozen = Object.fromEntries(
    Object.entries(registry).map(([key, definition]) => {
      if (definition.type !== "object") return [key, definition];

      const parsed = parseFeatureFlagValue(definition, definition.defaultValue);

      if (!parsed.success) {
        throw new Error(`The default of feature flag "${key}" does not match its schema`);
      }

      const frozenDefinition = { ...definition, defaultValue: parsed.value };

      // The default is already a parsed output, so reading it through the returned definition skips the schema.
      getValidatedObjectValues(frozenDefinition).add(parsed.value);

      return [key, frozenDefinition];
    }),
  );

  // SAFETY: Each entry keeps its definition; object defaults are replaced with their schema's frozen, idempotent output.
  return frozen as DefinedFeatureFlags<Registry>;
}

export type ParsedFeatureFlagValue<Value> = { success: true; value: Value } | { success: false };

function getValidatedObjectValues(definition: FeatureFlagObjectDefinition) {
  let validated = validatedObjectValues.get(definition);

  if (!validated) {
    validated = new WeakSet();
    validatedObjectValues.set(definition, validated);
  }

  return validated;
}

/**
 * Validates an evaluated value against its definition. Object values must be
 * JSON objects that pass the flag's schema with a JSON output the schema
 * returns unchanged when parsed again; the result is that output, deeply frozen.
 */
export function parseFeatureFlagValue<Definition extends FeatureFlagDefinition>(
  definition: Definition,
  value: FeatureFlagWireValue,
): ParsedFeatureFlagValue<FeatureFlagValue<Definition>> {
  if (definition.type !== "object") {
    const parsed = featureFlagScalarSchemas[definition.type].safeParse(value);

    // SAFETY: The scalar schema for `definition.type` produces that definition's value type.
    return parsed.success
      ? { success: true, value: parsed.data as FeatureFlagValue<Definition> }
      : { success: false };
  }

  const validated = getValidatedObjectValues(definition);

  if (value instanceof Object && validated.has(value)) {
    // SAFETY: Only frozen, idempotent outputs of this definition's schema are in the set.
    return { success: true, value: value as FeatureFlagValue<Definition> };
  }

  const json = featureFlagObjectSchema.safeParse(value);

  if (!json.success) return { success: false };

  const output = parseObjectOutput(definition.schema, json.data);

  if (output === undefined) return { success: false };

  // Frozen before the schema runs again, on its own copy, so a mutating transform can't reach it.
  const frozen = freezeFeatureFlagJson(output);
  const reparsed = parseObjectOutput(definition.schema, copyFeatureFlagJson(frozen));

  // The output is served and parsed again on every hop, so one that changes would drift.
  if (reparsed === undefined || !isSameFeatureFlagValue(reparsed, frozen)) {
    return { success: false };
  }

  validated.add(frozen);

  // SAFETY: The value is the schema's output, this definition's value type.
  return { success: true, value: frozen as FeatureFlagValue<Definition> };
}

/**
 * The schema's output for `value`, or `undefined` when the schema rejects it,
 * throws, or outputs anything but a JSON object.
 */
function parseObjectOutput(
  schema: z.ZodType,
  value: FeatureFlagObjectValue,
): FeatureFlagObjectValue | undefined {
  let parsed: ReturnType<z.ZodType["safeParse"]>;

  try {
    parsed = schema.safeParse(value);
  } catch {
    // A refinement or transform that throws rejects the value, like any other mismatch.
    return undefined;
  }

  if (!parsed.success) return undefined;

  const json = featureFlagObjectSchema.safeParse(parsed.data);

  return json.success ? json.data : undefined;
}

export function getFeatureFlagDefinition(
  registry: FeatureFlagRegistry,
  key: string,
): FeatureFlagDefinition | undefined {
  return Object.hasOwn(registry, key) ? registry[key] : undefined;
}

/** A mutable deep copy of a JSON value. */
function copyFeatureFlagJson<Value extends FeatureFlagJson>(value: Value): Value {
  // SAFETY: A JSON round trip of a JSON value has the same shape.
  return JSON.parse(JSON.stringify(value)) as Value;
}

/** A deeply frozen copy of a JSON value. */
export function freezeFeatureFlagJson<Value extends FeatureFlagJson>(value: Value): Value {
  // SAFETY: A JSON round trip of a JSON value has the same shape; the reviver only freezes.
  return JSON.parse(JSON.stringify(value), (_key, nested: FeatureFlagJson) =>
    Object.freeze(nested),
  ) as Value;
}

/** Structural equality for JSON values, ignoring object key order. */
export function isSameFeatureFlagValue(
  left: FeatureFlagWireValue | undefined,
  right: FeatureFlagWireValue | undefined,
) {
  return toCanonicalJson(left) === toCanonicalJson(right);
}

/** JSON text for a value with every object's keys sorted, so equal values serialize equally. */
export function toCanonicalJson(value: FeatureFlagWireValue | undefined) {
  return JSON.stringify(value, (_key, nested: FeatureFlagJson) =>
    nested instanceof Object && !Array.isArray(nested)
      ? Object.fromEntries(
          Object.entries(nested).toSorted(([left], [right]) =>
            left < right ? -1 : left > right ? 1 : 0,
          ),
        )
      : nested,
  );
}
