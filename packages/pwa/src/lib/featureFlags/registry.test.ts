import { describe, expect, expectTypeOf, test, vi } from "vite-plus/test";
import { z } from "zod";
import { defineFeatureFlags, parseFeatureFlagValue, type FeatureFlagValue } from "./registry.ts";

describe("object feature flags", () => {
  test("are typed by the schema output, the value they are served as", () => {
    const flags = defineFeatureFlags({
      limits: {
        type: "object",
        schema: z.object({ limit: z.number().default(1) }),
        defaultValue: {},
        description: "Limits.",
      },
    });

    expectTypeOf<FeatureFlagValue<(typeof flags)["limits"]>>().toEqualTypeOf<{ limit: number }>();
    expectTypeOf(flags.limits.defaultValue).toEqualTypeOf<{ limit: number }>();
    expect(flags.limits.defaultValue).toEqual({ limit: 1 });

    const coerced = defineFeatureFlags({
      limits: {
        type: "object",
        schema: z.object({ limit: z.coerce.number() }),
        defaultValue: { limit: "2" },
        description: "Coerced limits.",
      },
    });

    expectTypeOf(coerced.limits.defaultValue).toEqualTypeOf<{ limit: number }>();
    expect(coerced.limits.defaultValue).toEqual({ limit: 2 });
    expect(coerced.limits.defaultValue.limit.toFixed(0)).toBe("2");

    const maybeObject =
      Math.random() > 2
        ? ({ type: "boolean", defaultValue: false, description: "Toggle." } as const)
        : ({
            type: "object",
            schema: z.object({ limit: z.coerce.number() }),
            defaultValue: { limit: "2" },
            description: "Coerced union.",
          } as const);

    const unionFlags = defineFeatureFlags({ entry: maybeObject });

    if (unionFlags.entry.type !== "object") {
      throw new Error("Expected the object branch of the union definition");
    }

    expectTypeOf(unionFlags.entry.defaultValue).toEqualTypeOf<{ limit: number }>();
    expect(unionFlags.entry.defaultValue.limit.toFixed(0)).toBe("2");

    const parsed = parseFeatureFlagValue(flags.limits, {});

    expect(parsed).toEqual({ success: true, value: { limit: 1 } });
    expect(parsed.success && Object.isFrozen(parsed.value)).toBe(true);
  });

  test("serve a `.catch()` recovery, so the value always matches its type", () => {
    const flags = defineFeatureFlags({
      limits: {
        type: "object",
        schema: z.object({ limit: z.number().catch(1) }),
        defaultValue: { limit: 2 },
        description: "Limits.",
      },
    });

    const parsed = parseFeatureFlagValue(flags.limits, { limit: "wrong" });

    expect(parsed).toEqual({ success: true, value: { limit: 1 } });
    expect(parsed.success && Object.isFrozen(parsed.value)).toBe(true);
    expect(parsed.success && parsed.value.limit.toFixed(0)).toBe("1");
  });

  test("reject a schema whose output changes when parsed again", () => {
    const schema = z.object({ ms: z.number().transform((seconds) => seconds * 1000) });

    // Parsed on the Worker, again in the app, and again from the cache, it would keep growing.
    expect(
      parseFeatureFlagValue(
        { type: "object", schema, defaultValue: {}, description: "Timeouts." },
        { ms: 5 },
      ),
    ).toEqual({ success: false });

    expect(() =>
      defineFeatureFlags({
        timeouts: { type: "object", schema, defaultValue: { ms: 5 }, description: "Timeouts." },
      }),
    ).toThrow('The default of feature flag "timeouts" does not match its schema');
  });

  test("must have a default of their schema's input type", () => {
    const schema = z.object({ limit: z.number() });

    expect(() =>
      defineFeatureFlags({
        // @ts-expect-error The default must match the schema's input.
        limits: { type: "object", schema, defaultValue: { limit: "1" }, description: "Limits." },
      }),
    ).toThrow('The default of feature flag "limits" does not match its schema');
  });

  test("validate a frozen default once, when the registry is defined", () => {
    const schema = z.object({ limit: z.number() });
    const parse = vi.spyOn(schema, "safeParse");

    const flags = defineFeatureFlags({
      limits: { type: "object", schema, defaultValue: { limit: 1 }, description: "Limits." },
    });

    // Once to parse the default, and once more to check its output is idempotent.
    expect(parse).toHaveBeenCalledTimes(2);

    const first = parseFeatureFlagValue(flags.limits, flags.limits.defaultValue);
    const second = parseFeatureFlagValue(flags.limits, flags.limits.defaultValue);

    expect(first.success && first.value).toBe(flags.limits.defaultValue);
    expect(second.success && second.value).toBe(flags.limits.defaultValue);
    expect(Object.isFrozen(flags.limits.defaultValue)).toBe(true);
    expect(parse).toHaveBeenCalledTimes(2);
  });
});
