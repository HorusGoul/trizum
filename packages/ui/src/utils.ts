import clsx, { type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export type ClassName = ClassValue;

export function cn(...className: ClassName[]) {
  return twMerge(clsx(className));
}

/**
 * Accent focus ring for React Aria elements that expose `data-focus-visible`.
 * Uses an offset outline so it stays visible on accent fills and any surface.
 */
/**
 * Transition for press feedback. Only the properties that change are listed,
 * and the curve settles hard so the scale reads as a physical press.
 */
export const pressMotion =
  "transition-[scale,background-color,color,opacity] duration-160 ease-out-strong";

/**
 * Press feedback for controls smaller than a fingertip, such as icon buttons
 * and checkboxes. A finger covers them, so they grow past it instead of
 * shrinking under it, then spring back with a slight overshoot on release.
 */
export function growPressMotion(isPressing: boolean) {
  return cn(
    "transition-[scale,background-color,color,opacity]",
    isPressing
      ? "duration-160 ease-out-strong motion-safe:scale-110"
      : "duration-[300ms,160ms,160ms,160ms] ease-[var(--ease-out-back),var(--ease-out-strong),var(--ease-out-strong),var(--ease-out-strong)]",
  );
}

export const focusRing =
  "data-[focus-visible]:outline-solid data-[focus-visible]:outline-2 data-[focus-visible]:outline-offset-2 data-[focus-visible]:outline-accent-500 dark:data-[focus-visible]:outline-accent-400";

const isBoolean = <Value>(maybeBoolean: Value): maybeBoolean is Value & boolean =>
  maybeBoolean === true || maybeBoolean === false;

const toStringIfBoolean = <Value>(value: Value): string | Exclude<Value, boolean> => {
  if (isBoolean(value)) return String(value);

  // SAFETY: The boolean branch returned above, leaving only the non-boolean members of Value.
  return value as Exclude<Value, boolean>;
};

function isSimpleSubset<SchemaVariants extends Variants>(
  a: Omit<CompoundVariant<SchemaVariants>, "classes">,
  b: Options<SchemaVariants>,
) {
  return Object.entries(a).every(([key, value]) => {
    // SAFETY: Removing classes from CompoundVariant leaves only keys supplied by the variant schema.
    return b[key as keyof SchemaVariants] === value;
  });
}

type Variants = {
  [key: string]: {
    [key: string]: string;
  };
};

type CompoundVariant<SchemaVariants extends Variants> = {
  [Key in keyof SchemaVariants]?: keyof SchemaVariants[Key];
} & {
  classes: string;
};

type Options<SchemaVariants extends Variants> = {
  [Key in keyof SchemaVariants]?: keyof SchemaVariants[Key];
};

type Schema<SchemaVariants extends Variants> = {
  base: string;
  defaultVariants: {
    [K in keyof SchemaVariants]: keyof SchemaVariants[K];
  };
  variants: SchemaVariants;
  compoundVariants: CompoundVariant<SchemaVariants>[];
};

export type VariantsFromProps<
  Props extends Record<string, unknown>,
  RequiredProps = Required<Props>,
> = {
  [Key in keyof RequiredProps]: RequiredProps[Key] extends string | symbol | number
    ? {
        [Variant in RequiredProps[Key]]: string;
      }
    : never;
};

// Read the emitted function parameter directly so declaration consumers retain
// the same named variant keys as source consumers.
export type VariantProps<CvaFn> = CvaFn extends (...args: infer Args) => string
  ? NonNullable<Args[0]>
  : never;

export const cva =
  <SchemaVariants extends Variants>(schema: Partial<Schema<SchemaVariants>> = {}) =>
  (options: Options<SchemaVariants> = {}, classNames: ClassName = []) => {
    const { base, defaultVariants = {}, variants = {}, compoundVariants = [] } = schema;

    const optionsWithUndefinedsRemoved = { ...options };

    for (const key in optionsWithUndefinedsRemoved) {
      if (
        Object.hasOwn(optionsWithUndefinedsRemoved, key) &&
        optionsWithUndefinedsRemoved[key] === undefined
      ) {
        delete optionsWithUndefinedsRemoved[key];
      }
    }

    const currentOptions = {
      ...defaultVariants,
      ...optionsWithUndefinedsRemoved,
    };

    return cn([
      base,
      Object.keys(variants).map((variantName) => {
        // @ts-expect-error - idc about the types
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return
        return variants[variantName][
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          toStringIfBoolean(options[variantName]) ||
            // @ts-expect-error - idc about the types
            defaultVariants[variantName]
        ];
      }),
      compoundVariants.reduce<string[]>((list, { classes, ...compoundVariantOptions }) => {
        if (isSimpleSubset<SchemaVariants>(compoundVariantOptions, currentOptions)) {
          list.push(classes);
        }

        return list;
      }, []),
      classNames,
    ]);
  };
