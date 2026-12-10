import { describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import {
  assertValidFlagshipMetadata,
  buildDesiredFlagshipFlags,
  defineFlagshipFlagStates,
  parseDesiredFlagshipFlags,
  serializeDesiredFlagshipFlags,
} from "./flagshipConfig.ts";
import { featureFlagRegistries, flagshipFlagStates } from "./flagshipStates.ts";
import { defineFeatureFlags, type FeatureFlagJson } from "./registry.ts";

const client = defineFeatureFlags({
  newBalances: { type: "boolean", defaultValue: false, description: "New balances." },
  betaBanner: { type: "boolean", defaultValue: true, description: "Beta banner." },
  theme: { type: "string", defaultValue: "light", description: "Theme." },
  receiptLimits: {
    type: "object",
    schema: z.object({ perMinute: z.number().int().positive() }),
    defaultValue: { perMinute: 1 },
    description: "Receipt limits.",
  },
});

const server = defineFeatureFlags({
  syncBatchSize: { type: "number", defaultValue: 50, description: "Sync batch size." },
});

const registries = { client, server };

describe("defineFlagshipFlagStates", () => {
  test("derives an enabled, rule-free state serving each registry default", () => {
    const desired = buildDesiredFlagshipFlags(registries, defineFlagshipFlagStates(registries, {}));

    expect(desired).toEqual([
      {
        key: "newBalances",
        description: "New balances.",
        type: "boolean",
        enabled: true,
        default_variation: "off",
        variations: { off: false, on: true },
        rules: [],
        metadata: { managedBy: "trizum-flagship-sync", scope: "client" },
      },
      expect.objectContaining({ key: "betaBanner", default_variation: "on" }),
      expect.objectContaining({
        key: "theme",
        type: "string",
        default_variation: "default",
        variations: { default: "light" },
      }),
      expect.objectContaining({
        key: "receiptLimits",
        type: "object",
        variations: { default: { perMinute: 1 } },
      }),
      expect.objectContaining({
        key: "syncBatchSize",
        type: "number",
        variations: { default: 50 },
        metadata: { managedBy: "trizum-flagship-sync", scope: "server" },
      }),
    ]);
  });

  test("applies overrides with variations, AND/OR conditions, rollouts, and assigned priorities", () => {
    const states = defineFlagshipFlagStates(registries, {
      newBalances: { enabled: false, default_variation: "on" },
      receiptLimits: {
        variations: { standard: { perMinute: 1 }, generous: { perMinute: 5 } },
        default_variation: "standard",
        rules: [
          {
            priority: 1,
            conditions: [{ attribute: "platform", operator: "in", value: ["ios", "android"] }],
            serve_variation: "generous",
          },
          {
            conditions: [
              {
                logical_operator: "OR",
                clauses: [
                  { attribute: "country", operator: "equals", value: "ES" },
                  {
                    logical_operator: "AND",
                    clauses: [{ attribute: "locale", operator: "starts_with", value: "es" }],
                  },
                ],
              },
            ],
            serve_variation: "generous",
            rollout: { percentage: 12.5, attribute: "userId" },
          },
        ],
      },
    });

    expect(states.newBalances).toEqual({
      enabled: false,
      default_variation: "on",
      variations: { off: false, on: true },
      rules: [],
    });
    expect(states.receiptLimits.rules.map((rule) => rule.priority)).toEqual([1, 2]);
    expect(states.receiptLimits.rules[1].rollout).toEqual({
      percentage: 12.5,
      attribute: "userId",
    });
  });

  test("rejects a state for a flag no registry defines", () => {
    expect(() =>
      // @ts-expect-error Only registry keys can have a state.
      defineFlagshipFlagStates(registries, { missing: { enabled: false } }),
    ).toThrow('Flagship state for "missing" names no flag');
  });

  test("rejects variation values of the wrong type or shape", () => {
    expect(() =>
      // @ts-expect-error A string flag's variations are strings.
      defineFlagshipFlagStates(registries, { theme: { variations: { default: 1 } } }),
    ).toThrow('Variation "default" of flag "theme" is not a valid string value');

    expect(() =>
      defineFlagshipFlagStates(registries, {
        receiptLimits: { variations: { default: { perMinute: -1 } } },
      }),
    ).toThrow('Variation "default" of flag "receiptLimits" is not a valid object value');
  });

  test("rejects an object variation the schema would rewrite", () => {
    const withDefault = defineFeatureFlags({
      limits: {
        type: "object",
        schema: z.object({ perMinute: z.number().default(1) }),
        defaultValue: { perMinute: 1 },
        description: "Limits.",
      },
    });

    const rewriting = { client: withDefault, server: defineFeatureFlags({}) };

    expect(() =>
      defineFlagshipFlagStates(rewriting, { limits: { variations: { default: {} } } }),
    ).toThrow('Variation "default" of flag "limits" is not a valid object value');
  });

  test("rejects a default or served variation that doesn't exist", () => {
    expect(() =>
      // @ts-expect-error Boolean flags without variations serve "on" or "off".
      defineFlagshipFlagStates(registries, { newBalances: { default_variation: "yes" } }),
    ).toThrow(
      'Default variation "yes" of flag "newBalances" is not one of its variations: off, on',
    );

    expect(() =>
      defineFlagshipFlagStates(registries, {
        theme: {
          variations: { light: "light", dark: "dark" },
          default_variation: "light",
          // @ts-expect-error Rules serve one of the listed variations.
          rules: [{ conditions: [], serve_variation: "blue" }],
        },
      }),
    ).toThrow(`Rule 1's serve_variation "blue" of flag "theme" is not one of its variations`);
  });

  test("rejects rules Flagship would reject", () => {
    const withRules = (rules: readonly object[]) =>
      // SAFETY: These tests deliberately pass rules the types forbid, as untyped config could.
      defineFlagshipFlagStates(registries, { newBalances: { rules } as never });

    expect(() =>
      withRules([
        {
          conditions: [{ attribute: "plan", operator: "matches", value: "pro" }],
          serve_variation: "on",
        },
      ]),
    ).toThrow('Rule 1 of flag "newBalances" is not a valid Flagship rule');
    expect(() =>
      withRules([{ conditions: [], serve_variation: "on", rollout: { percentage: 101 } }]),
    ).toThrow("not a valid Flagship rule");
    expect(() =>
      withRules([{ conditions: [], serve_variation: "on", rollout: { percentage: 10.555 } }]),
    ).toThrow("not a valid Flagship rule");
    expect(() =>
      withRules([
        {
          conditions: [{ attribute: "plan", operator: "in", value: "pro" }],
          serve_variation: "on",
        },
      ]),
    ).toThrow("not a valid Flagship rule");
    expect(() => withRules([{ priority: 0, conditions: [], serve_variation: "on" }])).toThrow(
      "not a valid Flagship rule",
    );
    expect(() =>
      withRules([
        { priority: 2, conditions: [], serve_variation: "on" },
        { priority: 2, conditions: [], serve_variation: "off" },
      ]),
    ).toThrow("more than one rule with priority 2");
    expect(() =>
      withRules([
        { conditions: [], serve_variation: "on" },
        {
          conditions: [{ attribute: "plan", operator: "equals", value: "pro" }],
          serve_variation: "off",
        },
      ]),
    ).toThrow("after a rule that matches everyone");
  });
});

describe("Flagship limits", () => {
  const withRules = (rules: readonly object[]) =>
    // SAFETY: These tests deliberately pass rules the types forbid, as untyped config could.
    defineFlagshipFlagStates(registries, { newBalances: { rules } as never });

  const condition = (attribute: string, operator: string, value: FeatureFlagJson) => [
    { conditions: [{ attribute, operator, value }], serve_variation: "on" },
  ];

  test("accepts has and not_has with a scalar value", () => {
    expect(() => withRules(condition("roles", "has", "admin"))).not.toThrow();
    expect(() => withRules(condition("roles", "not_has", "admin"))).not.toThrow();
    expect(() => withRules(condition("roles", "has", ["admin"]))).toThrow(
      "not a valid Flagship rule",
    );
  });

  const invalidOperands: Array<[string, FeatureFlagJson]> = [
    ["equals", ["ES", "US"]],
    ["equals", { code: "ES" }],
    ["not_equals", ["ES"]],
    ["contains", { code: "ES" }],
    ["starts_with", ["E"]],
    ["ends_with", { code: "S" }],
    ["greater_than", ["1"]],
    ["greater_than", "1.2.3"],
    ["less_than", ""],
    ["less_than_or_equals", { version: 1 }],
    ["less_than_or_equals", "2026-99-99T00:00:00Z"],
    ["greater_than_or_equals", null],
    ["greater_than_or_equals", true],
    ["has", { code: "ES" }],
    ["not_has", ["ES"]],
    ["in", "ES"],
    ["in", [{ code: "ES" }]],
    ["not_in", [["ES"]]],
  ];

  const validOperands: Array<[string, FeatureFlagJson]> = [
    ["equals", "ES"],
    ["not_equals", null],
    ["contains", "S"],
    ["greater_than", 10],
    ["greater_than_or_equals", "42.5"],
    ["less_than", "2026-01-01T00:00:00Z"],
    ["less_than_or_equals", "2026-01-01T00:00:00+02:00"],
    ["has", "admin"],
    ["in", ["ES", "US", 1, true, null]],
    ["not_in", []],
  ];

  test.each(invalidOperands)("rejects a %s condition on %j when exported", (operator, value) => {
    expect(() => withRules(condition("country", operator, value))).toThrow(
      "not a valid Flagship rule",
    );
  });

  test.each(validOperands)("accepts a %s condition on %j when exported", (operator, value) => {
    expect(() => withRules(condition("country", operator, value))).not.toThrow();
  });

  /** A desired-flags file whose only rule has `value` as its operand, as untrusted code could write. */
  function desiredWithOperand(operator: string, value: FeatureFlagJson) {
    const desired = buildDesiredFlagshipFlags(
      registries,
      defineFlagshipFlagStates(registries, {
        newBalances: {
          rules: [
            {
              conditions: [{ attribute: "country", operator: "equals", value: "ES" }],
              serve_variation: "on",
            },
          ],
        },
      }),
    );

    return JSON.stringify({
      ...JSON.parse(serializeDesiredFlagshipFlags([])),
      flags: desired.map((flag) =>
        flag.key === "newBalances"
          ? {
              ...flag,
              rules: [
                { ...flag.rules[0], conditions: [{ attribute: "country", operator, value }] },
              ],
            }
          : flag,
      ),
    });
  }

  test.each(invalidOperands)("rejects a %s condition on %j when imported", (operator, value) => {
    expect(() => parseDesiredFlagshipFlags(desiredWithOperand(operator, value))).toThrow(
      "Desired flags are not valid",
    );
  });

  test.each(validOperands)("accepts a %s condition on %j when imported", (operator, value) => {
    expect(() => parseDesiredFlagshipFlags(desiredWithOperand(operator, value))).not.toThrow();
  });

  test("limits condition and rollout attributes to 1-64 characters", () => {
    expect(() => withRules(condition("a".repeat(64), "equals", 1))).not.toThrow();
    expect(() => withRules(condition("a".repeat(65), "equals", 1))).toThrow(
      "not a valid Flagship rule",
    );
    expect(() => withRules(condition("", "equals", 1))).toThrow("not a valid Flagship rule");

    const rollout = (attribute: string) =>
      withRules([{ conditions: [], serve_variation: "on", rollout: { percentage: 5, attribute } }]);

    expect(() => rollout("a".repeat(64))).not.toThrow();
    expect(() => rollout("a".repeat(65))).toThrow("not a valid Flagship rule");
    expect(() => rollout("")).toThrow("not a valid Flagship rule");
  });

  test("limits condition strings to 256 characters, alone or in a list", () => {
    const longest = "x".repeat(256);
    const tooLong = "x".repeat(257);

    expect(() => withRules(condition("locale", "equals", longest))).not.toThrow();
    expect(() => withRules(condition("locale", "in", ["es", longest]))).not.toThrow();
    expect(() => withRules(condition("locale", "equals", tooLong))).toThrow(
      "not a valid Flagship rule",
    );
    expect(() => withRules(condition("locale", "in", ["es", tooLong]))).toThrow(
      "not a valid Flagship rule",
    );
    expect(() => withRules(condition("locale", "not_in", [tooLong]))).toThrow(
      "not a valid Flagship rule",
    );
  });

  test.each(["a".repeat(65), "v1.0", "dark mode", "", "__proto__", "constructor", "prototype"])(
    "rejects a variation named %j",
    (name) => {
      // SAFETY: The JSON is a string-to-string object with a "light" key.
      const variations = JSON.parse(`{"light": "light", ${JSON.stringify(name)}: "dark"}`) as {
        light: string;
      };

      expect(() =>
        defineFlagshipFlagStates(registries, {
          theme: { variations, default_variation: "light" },
        }),
      ).toThrow(`Flag "theme" has a variation named "${name}"`);
    },
  );

  test("accepts a variation name of 64 letters, digits, hyphens, or underscores", () => {
    const name = `${"a".repeat(60)}_-9Z`;

    expect(() =>
      defineFlagshipFlagStates(registries, {
        theme: { variations: { [name]: "light" }, default_variation: name },
      }),
    ).not.toThrow();
  });

  test.each(["__proto__", "constructor", "prototype"])(
    "rejects a nested key named %s inside an object variation",
    (name) => {
      const loose = defineFeatureFlags({
        settings: {
          type: "object",
          schema: z.record(z.string(), z.json()),
          defaultValue: {},
          description: "Settings.",
        },
      });

      const looseRegistries = { client: loose, server: defineFeatureFlags({}) };

      // SAFETY: The JSON is an object of objects, which the record schema accepts.
      const value = JSON.parse(`{"limits": {${JSON.stringify(name)}: {"admin": true}}}`) as Record<
        string,
        FeatureFlagJson
      >;

      expect(() =>
        defineFlagshipFlagStates(looseRegistries, {
          settings: { variations: { default: value } },
        }),
      ).toThrow('Variation "default" of flag "settings" has a reserved key');
    },
  );

  test("rejects a constructor key in a variation object without a prototype", () => {
    const loose = defineFeatureFlags({
      settings: {
        type: "object",
        schema: z.record(z.string(), z.json()),
        defaultValue: {},
        description: "Settings.",
      },
    });

    const looseRegistries = { client: loose, server: defineFeatureFlags({}) };
    const value: Record<string, FeatureFlagJson> = Object.create(null);

    Object.defineProperty(value, "constructor", { value: 1, enumerable: true });

    expect(() =>
      defineFlagshipFlagStates(looseRegistries, {
        settings: { variations: { default: value } },
      }),
    ).toThrow('Variation "default" of flag "settings" has a reserved key');
  });

  test.each(["__proto__", "constructor"])(
    "rejects a %s key nested in a rule condition's value",
    (name) => {
      // SAFETY: The JSON is an object holding an object.
      const value = JSON.parse(`{${JSON.stringify(name)}: {"admin": true}}`) as Record<
        string,
        FeatureFlagJson
      >;

      expect(() =>
        defineFlagshipFlagStates(registries, {
          newBalances: {
            rules: [
              {
                // SAFETY: Untyped config can pass an object operand the types forbid.
                conditions: [{ attribute: "plan", operator: "equals", value: value as never }],
                serve_variation: "on",
              },
            ],
          },
        }),
      ).toThrow('Rule 1 of flag "newBalances" has a reserved key');
    },
  );

  test("limits a variation value to 10 KB of JSON", () => {
    // Two bytes of quotes, so this is exactly 10,240 bytes.
    const largest = "x".repeat(10 * 1024 - 2);

    expect(() =>
      defineFlagshipFlagStates(registries, { theme: { variations: { default: largest } } }),
    ).not.toThrow();
    expect(() =>
      defineFlagshipFlagStates(registries, { theme: { variations: { default: `${largest}x` } } }),
    ).toThrow('Variation "default" of flag "theme" is larger than 10240 bytes');
    // Multibyte characters count as their UTF-8 size.
    expect(() =>
      defineFlagshipFlagStates(registries, {
        theme: { variations: { default: "é".repeat(5200) } },
      }),
    ).toThrow("larger than 10240 bytes");
  });

  test("limits metadata to 32 entries, valid keys, and 2,048 bytes", () => {
    const entries = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, index) => [`k${index}`, index]));

    expect(() => assertValidFlagshipMetadata("x", entries(32))).not.toThrow();
    expect(() => assertValidFlagshipMetadata("x", entries(33))).toThrow("more than 32 entries");
    expect(() => assertValidFlagshipMetadata("x", { ["a".repeat(64)]: 1 })).not.toThrow();
    expect(() => assertValidFlagshipMetadata("x", { ["a".repeat(65)]: 1 })).toThrow(
      "invalid metadata key",
    );
    expect(() => assertValidFlagshipMetadata("x", { "": 1 })).toThrow("invalid metadata key");

    for (const name of ["__proto__", "constructor", "prototype"]) {
      // SAFETY: The JSON is an object with one numeric value.
      const metadata = JSON.parse(`{${JSON.stringify(name)}: 1}`) as Record<string, number>;

      expect(() => assertValidFlagshipMetadata("x", metadata)).toThrow(
        `invalid metadata key "${name}"`,
      );
    }

    // {"note":"…"} is 11 bytes around the value.
    expect(() => assertValidFlagshipMetadata("x", { note: "x".repeat(2048 - 11) })).not.toThrow();
    expect(() => assertValidFlagshipMetadata("x", { note: "x".repeat(2048 - 10) })).toThrow(
      "larger than 2048 bytes",
    );
  });
});

describe("buildDesiredFlagshipFlags", () => {
  test("rejects a key defined in both registries", () => {
    const duplicated = {
      client,
      server: defineFeatureFlags({
        theme: { type: "string", defaultValue: "dark", description: "Theme." },
      }),
    };

    expect(() => buildDesiredFlagshipFlags(duplicated, {})).toThrow(
      'Feature flag "theme" is defined in both the client and the server registry',
    );
  });

  test("rejects a key Flagship can't store", () => {
    const invalid = {
      client: defineFeatureFlags({
        "new.balances": { type: "boolean", defaultValue: false, description: "Dotted." },
      }),
      server: defineFeatureFlags({}),
    };

    expect(() => buildDesiredFlagshipFlags(invalid, {})).toThrow("can't be a Flagship key");
  });

  test("builds the committed state of the app's registries", () => {
    expect(() =>
      buildDesiredFlagshipFlags(featureFlagRegistries, flagshipFlagStates),
    ).not.toThrow();
  });
});
