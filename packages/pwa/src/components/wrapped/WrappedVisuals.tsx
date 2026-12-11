import { animate, m, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import {
  Fragment,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Avatar } from "@trizum/ui/Avatar";
import { cn } from "@trizum/ui/utils";
import { useMediaFile } from "#src/hooks/useMediaFile.ts";
import type { PartyParticipant } from "#src/models/party.ts";
import {
  WRAPPED_INK,
  WRAPPED_TICKER_ANGLE,
  WRAPPED_TICKER_METRICS,
  WRAPPED_TONES,
  createWrappedRandom,
  getStarburstPoints,
  getWrappedBarcode,
  getWrappedTickerRun,
  withAlpha,
  type WrappedPalette,
  type WrappedTickerBand,
} from "#src/lib/wrappedShare.ts";
import { FitText, ReceiptRows } from "./FitText.tsx";
import { useFitText } from "./useFitText.ts";
import { INK_OUTLINE, INK_SHADOW_SM, posterTextStyle } from "./wrappedInk.ts";
import { WRAPPED_EASE_OUT } from "./wrappedMotion.ts";
import { useWrappedStatic } from "./wrappedStaticContext.ts";

export { FitText, ReceiptRows };

const { paper, ink, vermilion, lime, cobalt, pink } = WRAPPED_INK;

/** Stickers and stamps land with a little overshoot; bars rise with less. */
const POP_SPRING = { type: "spring", duration: 0.55, bounce: 0.42 } as const;
const SLAM_SPRING = { type: "spring", duration: 0.42, bounce: 0.3 } as const;
const BAR_SPRING = { type: "spring", duration: 0.7, bounce: 0.22 } as const;

const INK_DROP: CSSProperties = { filter: "drop-shadow(5px 5px 0 #111111)" };
const INK_DROP_SM: CSSProperties = { filter: "drop-shadow(3px 3px 0 #111111)" };

/** Builds a ticket outline with inward semicircular bites along both short ends. */
function buildTicketPath(width: number, height: number): string {
  const inset = 1.25;
  const x0 = inset;
  const y0 = inset;
  const x1 = Math.max(x0 + 4, width - inset);
  const y1 = Math.max(y0 + 4, height - inset);
  const innerH = y1 - y0;
  const bites = innerH > 54 ? 3 : 2;
  const radius = Math.min(5.5, innerH / (bites * 3));
  const gap = innerH / (bites + 1);

  const parts: string[] = [`M ${x0} ${y0}`, `L ${x1} ${y0}`];

  for (let index = 1; index <= bites; index++) {
    const cy = y0 + gap * index;

    parts.push(`L ${x1} ${cy - radius}`, `A ${radius} ${radius} 0 0 0 ${x1} ${cy + radius}`);
  }

  parts.push(`L ${x1} ${y1}`, `L ${x0} ${y1}`);

  for (let index = bites; index >= 1; index--) {
    const cy = y0 + gap * index;

    parts.push(`L ${x0} ${cy + radius}`, `A ${radius} ${radius} 0 0 0 ${x0} ${cy - radius}`);
  }

  parts.push("Z");

  return parts.join(" ");
}

function svgId(id: string) {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

interface RevealProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Seconds after the slide appears. */
  delay?: number;
  /** Rise distance in px; the lead travels further than support. */
  distance?: number;
}

/** One entrance for one element: a fade with a short rise, collapsed to a fade for reduced motion. */
export function Reveal({
  children,
  className,
  style,
  delay = 0,
  distance = 16,
  as = "div",
}: RevealProps & { as?: "div" | "li" }) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  const motionProps = {
    className,
    style,
    initial: isStatic ? (false as const) : { opacity: 0, y: reduceMotion ? 0 : distance },
    animate: { opacity: 1, y: 0 },
    transition: {
      duration: isStatic ? 0 : reduceMotion ? 0.2 : 0.55,
      ease: WRAPPED_EASE_OUT,
      delay: reduceMotion ? 0 : delay,
    },
  };

  return as === "li" ? (
    <m.li {...motionProps}>{children}</m.li>
  ) : (
    <m.div {...motionProps}>{children}</m.div>
  );
}

/**
 * Printed objects (receipts, tickets) drop onto the poster: a rise with a twist that settles
 * on the object's own tilt.
 */
export function Drop({
  children,
  className,
  style,
  delay = 0,
  tilt = 0,
  as = "div",
}: Omit<RevealProps, "distance"> & { tilt?: number; as?: "div" | "li" }) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  const motionProps = {
    className,
    style,
    initial: isStatic
      ? (false as const)
      : reduceMotion
        ? { opacity: 0, rotate: tilt }
        : { opacity: 0, y: 48, rotate: tilt + (tilt >= 0 ? 6 : -6), scale: 0.96 },
    animate: { opacity: 1, y: 0, rotate: tilt, scale: 1 },
    transition: isStatic
      ? { duration: 0 }
      : reduceMotion
        ? { duration: 0.2 }
        : { type: "spring" as const, duration: 0.7, bounce: 0.28, delay },
  };

  return as === "li" ? (
    <m.li {...motionProps}>{children}</m.li>
  ) : (
    <m.div {...motionProps}>{children}</m.div>
  );
}

/** A sticker "pop": springs from 40% with a counter-spin. Never starts from scale 0. */
export function Pop({
  children,
  className,
  style,
  delay = 0,
  rotate = 0,
}: Omit<RevealProps, "distance"> & { rotate?: number }) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  return (
    <m.div
      className={className}
      style={style}
      initial={
        isStatic
          ? false
          : reduceMotion
            ? { opacity: 0, rotate }
            : { opacity: 0, scale: 0.4, rotate: rotate - (rotate >= 0 ? 28 : -28) }
      }
      animate={{ opacity: 1, scale: 1, rotate }}
      transition={
        isStatic ? { duration: 0 } : reduceMotion ? { duration: 0.2 } : { ...POP_SPRING, delay }
      }
    >
      {children}
    </m.div>
  );
}

/** Counts up to `value` without re-rendering React on every frame. */
export function CountUp({
  value,
  format,
  delay = 0.2,
  duration = 0.85,
  className,
}: {
  value: number;
  format: (value: number) => string;
  delay?: number;
  duration?: number;
  className?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const count = useMotionValue(reduceMotion ? value : 0);
  const text = useTransform(count, (latest) => format(Math.round(latest)));

  useEffect(() => {
    if (reduceMotion) {
      count.set(value);

      return;
    }

    const controls = animate(count, value, {
      duration,
      delay,
      ease: WRAPPED_EASE_OUT,
      onComplete: () => count.set(value),
    });

    return () => controls.stop();
  }, [count, delay, duration, reduceMotion, value]);

  return (
    <m.span className={cn("tabular-nums", className)} aria-hidden="true">
      {text}
    </m.span>
  );
}

/** A participant's avatar photo when there is one, initials on a risograph ink disc otherwise. */
export function WrappedAvatar({
  avatarId,
  name,
  fill = lime,
  className,
  style,
}: {
  avatarId?: PartyParticipant["avatarId"];
  name: string;
  /** Risograph ink fill used for initials avatars to match the share cards. */
  fill?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const classes = cn(INK_OUTLINE, "shrink-0 font-black uppercase", className);
  const textColor = fill === ink || fill === cobalt || fill === WRAPPED_INK.vermilion ? paper : ink;

  const fallbackStyle: CSSProperties = {
    backgroundColor: fill,
    color: textColor,
    filter: "drop-shadow(2px 2px 0 #111111)",
    ...style,
  };

  const fallback = <Avatar className={classes} name={name} style={fallbackStyle} />;

  if (!avatarId) return fallback;

  return (
    <Suspense fallback={fallback}>
      <WrappedAvatarImage
        avatarId={avatarId}
        name={name}
        className={classes}
        style={fallbackStyle}
      />
    </Suspense>
  );
}

function WrappedAvatarImage({
  avatarId,
  name,
  className,
  style,
}: {
  avatarId: NonNullable<PartyParticipant["avatarId"]>;
  name: string;
  className?: string;
  style?: CSSProperties;
}) {
  const { url } = useMediaFile(avatarId);

  return <Avatar className={className} name={name} url={url} style={style} />;
}

// Type ---------------------------------------------------------------------------------

/** Mono, tracked-out uppercase: the receipt voice of every label. */
export function Eyebrow({
  children,
  color,
  className,
  delay = 0.05,
}: {
  children: ReactNode;
  color: string;
  className?: string;
  delay?: number;
}) {
  return (
    <Reveal delay={delay} distance={8}>
      <p
        className={cn(
          "font-mono text-[11px] leading-none font-bold tracking-[0.14em] uppercase",
          className,
        )}
        style={{ color }}
      >
        {children}
      </p>
    </Reveal>
  );
}

/** The massive condensed-feeling poster headline, scaled down when a language runs long. */
export function PosterHeadline({
  children,
  palette,
  className,
  color,
  shadow,
  size = "text-[min(11.5cqw,6.4cqh)]",
  maxLines = 3,
  delay = 0.1,
}: {
  children: ReactNode;
  palette: WrappedPalette;
  className?: string;
  color?: string;
  shadow?: boolean;
  /** Font size utility; sizes follow the stage through container units. */
  size?: string;
  /** Maximum lines before the headline scales down to keep room for the slide's graphic. */
  maxLines?: number;
  delay?: number;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const hasShadow = shadow ?? palette.shadowText;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useFitText(headingRef, {
    contentKey: children,
    maxLines,
    minScale: 0.45,
    minPx: 18,
  });

  return (
    <m.h2
      ref={headingRef}
      className={cn(
        size,
        "w-full leading-[0.88] font-black tracking-[-0.045em] text-balance uppercase",
        className,
      )}
      style={{
        color: color ?? palette.text,
        ...(hasShadow ? posterTextStyle() : undefined),
      }}
      initial={
        isStatic ? false : { opacity: 0, y: reduceMotion ? 0 : 28, skewY: reduceMotion ? 0 : 4 }
      }
      animate={{ opacity: 1, y: 0, skewY: 0 }}
      transition={{
        duration: isStatic ? 0 : reduceMotion ? 0.2 : 0.6,
        ease: WRAPPED_EASE_OUT,
        delay: isStatic ? 0 : delay,
      }}
    >
      {children}
    </m.h2>
  );
}

// Printed objects ------------------------------------------------------------------------

/** A row of zig-zag teeth; stretched to its box with a constant-width ink stroke. */
function ZigEdge({ side, color, teeth }: { side: "top" | "bottom"; color: string; teeth: number }) {
  const width = teeth * 10;
  let outline = "M0 10";

  for (let index = 0; index < teeth; index++) {
    outline += ` L${index * 10 + 5} 0 L${index * 10 + 10} 10`;
  }

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} 10`}
      preserveAspectRatio="none"
      className={cn(
        "block h-[6.5px] w-full overflow-visible",
        side === "top" ? "-mb-px" : "-mt-px rotate-180",
      )}
    >
      <path d={`${outline} Z`} fill={color} />
      <path
        d={outline}
        fill="none"
        stroke={ink}
        strokeWidth={2.5}
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Thermal receipt paper: serrated top and bottom, ink keyline, hard shadow. */
export function ReceiptCard({
  children,
  className,
  bodyClassName,
  color = paper,
  teeth = 28,
}: {
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  color?: string;
  teeth?: number;
}) {
  return (
    <div className={cn("relative", className)} style={INK_DROP}>
      <ZigEdge side="top" color={color} teeth={teeth} />
      <div
        className={cn("border-x-[2.5px] border-[#111111] px-5 py-3", bodyClassName)}
        style={{ backgroundColor: color, color: ink }}
      >
        {children}
      </div>
      <ZigEdge side="bottom" color={color} teeth={teeth} />
    </div>
  );
}

/** A ticket strip with true perforated bites and a contour drop shadow on both short ends. */
export function TicketStub({
  children,
  className,
  color = paper,
}: {
  children: ReactNode;
  className?: string;
  color?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRef = useRef<SVGPathElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const svg = svgRef.current;
    const path = pathRef.current;

    if (!container || !svg || !path) return;

    const sync = () => {
      const width = container.offsetWidth;
      const height = container.offsetHeight;

      if (width <= 0 || height <= 0) return;

      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      path.setAttribute("d", buildTicketPath(width, height));
    };

    sync();

    const observer = new ResizeObserver(sync);

    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <svg
        ref={svgRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        style={INK_DROP_SM}
      >
        <path ref={pathRef} fill={color} stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
      </svg>
      <div className={cn("relative px-6 py-2.5", className)} style={{ color: ink }}>
        {children}
      </div>
    </div>
  );
}

/** A tilted rubber stamp that slams down and shrinks its type to stay inside its container. */
export function InkStamp({
  children,
  color = WRAPPED_INK.vermilion,
  tilt = -8,
  delay = 0.6,
  className,
}: {
  children: ReactNode;
  color?: string;
  tilt?: number;
  delay?: number;
  className?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const textRef = useRef<HTMLSpanElement>(null);

  useFitText(textRef, {
    contentKey: children,
    maxLines: 1,
    minScale: 0.4,
    minPx: 10,
    observeAncestorLevel: 2,
  });

  return (
    <m.div
      className={cn("inline-block max-w-full rounded-lg border-[3px] p-[3px]", className)}
      style={{ borderColor: color, color }}
      initial={
        isStatic
          ? false
          : reduceMotion
            ? { opacity: 0, rotate: tilt }
            : { opacity: 0, scale: 1.9, rotate: tilt - 10 }
      }
      animate={{ opacity: 1, scale: 1, rotate: tilt }}
      transition={
        isStatic ? { duration: 0 } : reduceMotion ? { duration: 0.2 } : { ...SLAM_SPRING, delay }
      }
    >
      <span
        ref={textRef}
        className="block overflow-hidden rounded-[5px] border-[1.5px] px-2.5 pt-1 pb-0.5 text-center leading-[0.95] font-black tracking-[-0.02em] text-ellipsis whitespace-nowrap uppercase"
        style={{ borderColor: color }}
      >
        {children}
      </span>
    </m.div>
  );
}

/** A jagged pop-art starburst with a short label, popped in with a spin and auto-fitted inside the points. */
export function StarburstSticker({
  children,
  color = pink,
  textColor = ink,
  size = 84,
  points = 14,
  tilt = -10,
  delay = 0.8,
  className,
  textClassName,
  fontScale = 0.24,
}: {
  children?: ReactNode;
  color?: string;
  textColor?: string;
  size?: number;
  points?: number;
  tilt?: number;
  delay?: number;
  className?: string;
  textClassName?: string;
  /** Label size as a share of the sticker; long labels shrink automatically to stay inside. */
  fontScale?: number;
}) {
  const boundsRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useFitText(textRef, {
    contentKey: children,
    maxLines: 3,
    minScale: 0.42,
    minPx: 8.5,
    basePx: size * fontScale,
    fitHeight: true,
    boundsRef,
  });

  const polygon = getStarburstPoints(points, 48, 36)
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(" ");

  return (
    <Pop delay={delay} rotate={tilt} className={cn("relative shrink-0", className)}>
      <div
        className="relative flex items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg aria-hidden="true" viewBox="-54 -54 112 112" className="absolute inset-0 size-full">
          <polygon points={polygon} transform="translate(4 4)" fill={ink} />
          <polygon
            points={polygon}
            fill={color}
            stroke={ink}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        </svg>
        {children ? (
          <div
            ref={boundsRef}
            className="relative flex items-center justify-center overflow-hidden"
            style={{ width: size * 0.66, height: size * 0.62 }}
          >
            <span
              ref={textRef}
              className={cn(
                "block max-h-full w-full text-center leading-[0.92] font-black tracking-[-0.04em] uppercase",
                textClassName,
              )}
              style={{ color: textColor, fontSize: size * fontScale }}
            >
              {children}
            </span>
          </div>
        ) : null}
      </div>
    </Pop>
  );
}

/** A fake but stable barcode. */
export function Barcode({ seed, className }: { seed: string; className?: string }) {
  const bars = getWrappedBarcode(seed);
  const offsets = bars.map((_, index) => bars.slice(0, index).reduce((sum, unit) => sum + unit, 0));
  const total = bars.reduce((sum, unit) => sum + unit, 0);

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${total} 20`}
      preserveAspectRatio="none"
      className={cn("block h-9 w-full", className)}
    >
      {bars.map((size, index) =>
        index % 2 === 0 ? (
          <rect key={index} x={offsets[index]} width={size} height={20} fill={ink} />
        ) : null,
      )}
    </svg>
  );
}

/** A row of a thermal receipt: label, dotted leader, value. */
export function DottedRow({
  label,
  value,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-wrapped-row=""
      className={cn("flex min-w-0 items-baseline gap-1.5 font-mono uppercase", className)}
    >
      <span data-wrapped-label="" className="max-w-[65%] shrink-0 truncate">
        {label}
      </span>
      <span
        aria-hidden="true"
        className="min-w-3 flex-1 translate-y-[-0.2em] border-b-[2.5px] border-dotted border-[#111111]"
      />
      <span data-wrapped-value="" className="min-w-0 truncate text-right">
        {value}
      </span>
    </div>
  );
}

export function DottedRule({ className }: { className?: string }) {
  return (
    <hr
      aria-hidden="true"
      className={cn("my-2 border-0 border-t-[2.5px] border-dotted border-[#111111]", className)}
    />
  );
}

export function DashedRule({ className }: { className?: string }) {
  return (
    <hr
      aria-hidden="true"
      className={cn("my-2 border-0 border-t-2 border-dashed border-[#111111]", className)}
    />
  );
}

/** A horizontal ink-outlined progress bar that fills from the left. */
export function InkBar({
  ratio,
  color,
  track = paper,
  delay = 0,
  className,
}: {
  ratio: number;
  color: string;
  track?: string;
  delay?: number;
  className?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const target = Math.min(1, Math.max(ratio, 0.04));

  return (
    <div
      className={cn("relative h-5 overflow-hidden rounded-[9999px]", INK_OUTLINE, className)}
      style={{ backgroundColor: track, filter: "drop-shadow(2px 2px 0 #111111)" }}
    >
      <m.div
        className="absolute inset-0 border-r-[2.5px] border-[#111111]"
        style={{ backgroundColor: color }}
        initial={isStatic ? false : { x: `${((reduceMotion ? target : 0) - 1) * 100}%` }}
        animate={{ x: `${(target - 1) * 100}%` }}
        transition={reduceMotion ? { duration: 0 } : { ...BAR_SPRING, delay }}
      />
    </div>
  );
}

// Poster backgrounds -----------------------------------------------------------------------

/** The full-bleed layer behind a slide's content, for pop-art motifs. */
export function PosterLayer({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {children}
    </div>
  );
}

const PAPER_GRAIN_SPECKLES = (() => {
  const random = createWrappedRandom("paper-grain-v1");

  return Array.from({ length: 120 }, () => ({
    x: Number((random() * 96).toFixed(1)),
    y: Number((random() * 96).toFixed(1)),
    r: Number((0.45 + random() * 0.65).toFixed(2)),
    light: random() > 0.5,
  }));
})();

/**
 * Fine screenprint paper grain over the stage. Uses a lightweight tiled vector speckle pattern
 * instead of `<feTurbulence>` + `mix-blend-overlay` so Android WebView never drops GPU tiles
 * during horizontal swipes, while exporting crisply through `modern-screenshot`.
 */
export function PaperGrain() {
  const id = svgId(useId());

  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] size-full">
      <defs>
        <pattern id={id} width="96" height="96" patternUnits="userSpaceOnUse">
          {PAPER_GRAIN_SPECKLES.map((dot, index) => (
            <circle
              key={index}
              cx={dot.x}
              cy={dot.y}
              r={dot.r}
              fill={dot.light ? paper : ink}
              fillOpacity={dot.light ? 0.055 : 0.065}
            />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/** Slow continuous rotation for decorative graphics. Transform-only; still for reduced motion. */
function useSpin(duration: number, direction = 1) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  return reduceMotion
    ? {}
    : {
        animate: { rotate: 360 * direction },
        transition: { duration, repeat: Infinity, ease: "linear" as const },
      };
}

/** Wedges radiating from the center of the box, like a printed sunburst. */
export function SunburstRays({
  color,
  className,
  count = 18,
  spin = 90,
}: {
  color: string;
  className?: string;
  count?: number;
  spin?: number;
}) {
  const spinProps = useSpin(spin);

  const wedges = Array.from({ length: count }, (_, index) => {
    const start = (index / count) * Math.PI * 2;
    const end = start + Math.PI / count;

    return `M0 0 L${Math.cos(start) * 100} ${Math.sin(start) * 100} L${Math.cos(end) * 100} ${Math.sin(end) * 100} Z`;
  });

  return (
    <m.svg viewBox="-100 -100 200 200" className={cn("absolute", className)} {...spinProps}>
      <path d={wedges.join(" ")} fill={color} />
    </m.svg>
  );
}

/** Parses a CSS percentage origin like "100% 0%" into [0..1, 0..1] fractions. */
function parseHalftoneOrigin(origin: string): [number, number] {
  const tokens = origin.trim().split(/\s+/);

  const toFraction = (token: string | undefined, fallback: number) => {
    if (!token) return fallback;

    if (token === "left" || token === "top") return 0;

    if (token === "center") return 0.5;

    if (token === "right" || token === "bottom") return 1;

    const parsed = Number.parseFloat(token);

    return Number.isFinite(parsed) ? parsed / 100 : fallback;
  };

  return [toFraction(tokens[0], 1), toFraction(tokens[1], 0)];
}

/**
 * Builds a single SVG path of shrinking screenprint halftone dots whose radius tapers smoothly to
 * zero before every open edge of the box (never chopping off large dots in a flat rectangle).
 */
function buildHalftoneDotsPath(width: number, height: number, step: number, origin: string) {
  const [oxFrac, oyFrac] = parseHalftoneOrigin(origin);
  const ox = width * oxFrac;
  const oy = height * oyFrac;
  const rx = Math.max(1, oxFrac === 0 || oxFrac === 1 ? width : Math.max(ox, width - ox));
  const ry = Math.max(1, oyFrac === 0 || oyFrac === 1 ? height : Math.max(oy, height - oy));
  const parts: string[] = [];

  for (let row = 0; row * step < height + step; row++) {
    for (let col = 0; col * step < width + step; col++) {
      const cx = col * step + (row % 2 ? step / 2 : 0);
      const cy = row * step;
      const t = Math.hypot((cx - ox) / rx, (cy - oy) / ry);
      const falloff = Math.max(0, 1 - t);
      const r = (step / 2.2) * falloff;

      if (r < 0.45) continue;

      const d = (r * 2).toFixed(2);
      const rFixed = r.toFixed(2);

      parts.push(
        `M${(cx - r).toFixed(2)} ${cy.toFixed(2)}a${rFixed} ${rFixed} 0 1 0 ${d} 0a${rFixed} ${rFixed} 0 1 0 -${d} 0`,
      );
    }
  }

  return parts.join("");
}

/** True screenprint halftone dots whose radius shrinks smoothly away from `origin`. */
export function Halftone({
  color,
  fadeColor,
  className,
  origin = "100% 0%",
  dot = 10,
}: {
  color: string;
  /** Optional canvas color gradient painted under the dots so backdrop motifs dissolve behind them. */
  fadeColor?: string;
  className?: string;
  /** Where the dots are largest, as a CSS position. */
  origin?: string;
  dot?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRef = useRef<SVGPathElement>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const svg = svgRef.current;
    const path = pathRef.current;

    if (!box || !svg || !path) return;

    const sync = () => {
      const width = box.offsetWidth;
      const height = box.offsetHeight;

      if (width <= 0 || height <= 0) return;

      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      path.setAttribute("d", buildHalftoneDotsPath(width, height, dot, origin));
    };

    sync();

    const observer = new ResizeObserver(sync);

    observer.observe(box);

    return () => observer.disconnect();
  }, [dot, origin]);

  let fadeStyle: CSSProperties | undefined;

  if (fadeColor) {
    const [oxFrac, oyFrac] = parseHalftoneOrigin(origin);
    const rxPct = oxFrac === 0 || oxFrac === 1 ? 100 : Math.max(oxFrac, 1 - oxFrac) * 100;
    const ryPct = oyFrac === 0 || oyFrac === 1 ? 100 : Math.max(oyFrac, 1 - oyFrac) * 100;

    fadeStyle = {
      backgroundImage: `radial-gradient(ellipse ${rxPct}% ${ryPct}% at ${origin}, ${fadeColor} 0%, ${fadeColor} 58%, ${withAlpha(fadeColor, 0.84)} 74%, ${withAlpha(fadeColor, 0.24)} 88%, ${withAlpha(fadeColor, 0)} 98%)`,
    };
  }

  return (
    <div ref={boxRef} className={cn("absolute overflow-hidden", className)} style={fadeStyle}>
      <svg ref={svgRef} aria-hidden="true" className="block size-full">
        <path ref={pathRef} fill={color} />
      </svg>
    </div>
  );
}

/** A checkered band with an ink edge. */
export function CheckerBand({
  className,
  dark = ink,
  light = paper,
  cell = 14,
}: {
  className?: string;
  dark?: string;
  light?: string;
  cell?: number;
}) {
  return (
    <div
      className={cn("absolute", INK_OUTLINE, className)}
      style={{
        backgroundImage: `repeating-conic-gradient(${dark} 0 25%, ${light} 0 50%)`,
        backgroundSize: `${cell * 2}px ${cell * 2}px`,
      }}
    />
  );
}

/** A band whose top edge is a row of true half-circle scallops over a solid fill, drifting sideways. */
export function ScallopBand({
  color,
  className,
  drift = 18,
  radius = 20,
}: {
  color: string;
  className?: string;
  drift?: number;
  radius?: number;
}) {
  const reduceMotion = useReducedMotion();
  const count = 10;
  const diameter = radius * 2;
  const span = count * diameter;
  let path = `M0 ${radius}`;

  for (let index = 0; index < count; index++) {
    path += ` A${radius} ${radius} 0 0 1 ${(index + 1) * diameter} ${radius}`;
  }

  path += ` L${span} ${radius + 2} L0 ${radius + 2} Z`;

  return (
    <div className={cn("absolute flex flex-col overflow-hidden", className)}>
      <div className="relative shrink-0 overflow-hidden" style={{ height: radius }}>
        <m.svg
          viewBox={`0 0 ${span * 2} ${radius + 2}`}
          preserveAspectRatio="xMinYMax slice"
          className="absolute inset-y-0 left-0 h-full"
          style={{ width: span * 2 }}
          animate={reduceMotion ? undefined : { x: [0, -span] }}
          transition={{ duration: drift, repeat: Infinity, ease: "linear" }}
        >
          <path d={path} fill={color} />
          <path d={path} fill={color} transform={`translate(${span} 0)`} />
        </m.svg>
      </div>
      <div className="-mt-px flex-1" style={{ backgroundColor: color }} />
    </div>
  );
}

/** A thick wavy ribbon with an ink edge, drifting sideways forever. */
export function Squiggle({
  color,
  className,
  drift = 14,
  thickness = 14,
}: {
  color: string;
  className?: string;
  drift?: number;
  thickness?: number;
}) {
  const reduceMotion = useReducedMotion();
  const wave = "M-10 30 C 15 5, 35 5, 50 30 S 85 55, 100 30 S 135 5, 150 30 S 185 55, 210 30";

  return (
    <div className={cn("absolute overflow-hidden", className)}>
      <m.svg
        viewBox="0 0 200 60"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-[200%]"
        animate={reduceMotion ? undefined : { x: ["0%", "-50%"] }}
        transition={{ duration: drift, repeat: Infinity, ease: "linear" }}
      >
        <path d={wave} fill="none" stroke={ink} strokeWidth={thickness + 5} strokeLinecap="round" />
        <path d={wave} fill="none" stroke={color} strokeWidth={thickness} strokeLinecap="round" />
      </m.svg>
    </div>
  );
}

/** A decorative starburst that slowly spins. */
export function SpinBurst({
  color,
  className,
  points = 14,
  inner = 0.7,
  outline = ink,
  spin = 40,
  direction = 1,
  shadow = false,
}: {
  color: string;
  className?: string;
  points?: number;
  inner?: number;
  outline?: string;
  spin?: number;
  direction?: number;
  shadow?: boolean;
}) {
  const spinProps = useSpin(spin, direction);

  const polygon = getStarburstPoints(points, 48, 48 * inner, 0.12)
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(" ");

  return (
    <svg viewBox="-56 -56 116 116" className={cn("absolute", className)}>
      {shadow ? (
        <g transform="translate(5 5)">
          <m.polygon
            points={polygon}
            fill={ink}
            style={{ transformOrigin: "0px 0px" }}
            {...spinProps}
          />
        </g>
      ) : null}
      <m.polygon
        points={polygon}
        fill={color}
        stroke={outline}
        strokeWidth={3}
        strokeLinejoin="round"
        style={{ transformOrigin: "0px 0px" }}
        {...spinProps}
      />
    </svg>
  );
}

const tickerSize = (fraction: number) => `${fraction * 100}cqw`;

/**
 * A full-bleed diagonal strip of expense names that drifts sideways forever, like ticker
 * tape. The marquee holds two identical halves and slides by one half per loop, so the seam
 * never shows. Transform-only; still for reduced motion. `wrappedShare` prints the same band
 * on the share card, frozen at its first frame.
 */
export function ExpenseTickerBand({
  items,
  variant = "tone",
  bandColor,
  textColor,
  ruleColor,
  angle = WRAPPED_TICKER_ANGLE,
  drift = 26,
  reverse = false,
  className,
  style,
}: {
  items: readonly string[];
  variant?: WrappedTickerBand["variant"];
  bandColor?: string;
  textColor: string;
  ruleColor?: string;
  /** Degrees; negative rises to the right. */
  angle?: number;
  /** Seconds per loop. */
  drift?: number;
  reverse?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const reduceMotion = useReducedMotion();
  const run = getWrappedTickerRun(items);

  if (run.length === 0) return null;

  const metrics = WRAPPED_TICKER_METRICS;
  const rule = ruleColor ?? textColor;
  const seen = new Map<string, number>();

  // The run repeats names, so each entry is keyed by its name and repetition.
  const entries = run.map((name) => {
    const repeat = seen.get(name) ?? 0;

    seen.set(name, repeat + 1);

    return { name, key: `${name}:${repeat}` };
  });

  const ruleInset = tickerSize(metrics.ruleOuter + metrics.ruleGap);

  const half = (
    <span className="flex shrink-0 items-center">
      {entries.map(({ name, key }) => (
        <Fragment key={key}>
          <span style={{ paddingInline: `${metrics.starPadding}em` }}>★</span>
          <span>{name}</span>
        </Fragment>
      ))}
    </span>
  );

  return (
    <div
      className={cn("absolute -translate-y-1/2 overflow-hidden", className)}
      style={{
        left: `${-metrics.overhang * 100}%`,
        width: `${(1 + metrics.overhang * 2) * 100}%`,
        height: tickerSize(variant === "ruled" ? metrics.ruledHeight : metrics.toneHeight),
        rotate: `${angle}deg`,
        backgroundColor: bandColor,
        color: textColor,
        ...style,
      }}
    >
      {variant === "ruled" ? (
        <>
          <span
            className="absolute inset-x-0 top-0"
            style={{ height: tickerSize(metrics.ruleOuter), backgroundColor: rule }}
          />
          <span
            className="absolute inset-x-0"
            style={{ top: ruleInset, height: tickerSize(metrics.ruleInner), backgroundColor: rule }}
          />
          <span
            className="absolute inset-x-0"
            style={{
              bottom: ruleInset,
              height: tickerSize(metrics.ruleInner),
              backgroundColor: rule,
            }}
          />
          <span
            className="absolute inset-x-0 bottom-0"
            style={{ height: tickerSize(metrics.ruleOuter), backgroundColor: rule }}
          />
        </>
      ) : null}
      <m.div
        className="absolute inset-y-0 left-0 flex w-max items-center leading-none font-black tracking-[-0.02em] whitespace-pre uppercase"
        style={{ fontSize: tickerSize(metrics.fontSize) }}
        animate={reduceMotion ? undefined : { x: reverse ? ["-50%", "0%"] : ["0%", "-50%"] }}
        transition={{ duration: drift, repeat: Infinity, ease: "linear" }}
      >
        {half}
        {half}
      </m.div>
    </div>
  );
}

function rotateTickerItems(items: readonly string[], offset: number): string[] {
  if (items.length <= 1) return [...items];

  const shift = ((offset % items.length) + items.length) % items.length;

  return [...items.slice(shift), ...items.slice(0, shift)];
}

/** A slide's ticker bands, placed from the layout the share card prints too. */
export function WrappedTickerBands({
  items,
  bands,
}: {
  items: readonly string[] | undefined;
  bands: readonly WrappedTickerBand[];
}) {
  if (!items || items.length === 0) return null;

  return (
    <>
      {bands.map((band, index) => (
        <ExpenseTickerBand
          key={`${band.variant}-${band.top}`}
          items={rotateTickerItems(items, index * 2)}
          variant={band.variant}
          bandColor={band.bandColor}
          textColor={band.textColor}
          ruleColor={band.ruleColor}
          drift={band.drift}
          reverse={band.reverse}
          style={{ top: `${band.top * 100}%` }}
        />
      ))}
    </>
  );
}

const POSTER_WALL_ROWS = [
  { top: "10%", style: "outline" as const, drift: 44, reverse: true },
  { top: "23%", style: "solid" as const, drift: 40, reverse: false },
  { top: "36%", style: "outline" as const, drift: 36, reverse: true },
  { top: "49%", style: "solid" as const, drift: 46, reverse: false },
  { top: "62%", style: "outline" as const, drift: 38, reverse: true },
  { top: "75%", style: "solid" as const, drift: 42, reverse: false },
  { top: "88%", style: "outline" as const, drift: 48, reverse: true },
] as const;

/**
 * Oversized horizontal screenprint typography wallpaper: alternates solid tone-on-tone and
 * hollow outline display rows running edge-to-edge behind the foreground chart.
 */
export function ExpensePosterWall({
  items,
  fillColor = WRAPPED_TONES.vermilionDeep,
  strokeColor = WRAPPED_TONES.vermilionLight,
}: {
  items: readonly string[] | undefined;
  fillColor?: string;
  strokeColor?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  if (!items || items.length === 0) return null;

  return (
    <>
      {POSTER_WALL_ROWS.map((row, rowIndex) => {
        const run = getWrappedTickerRun(rotateTickerItems(items, rowIndex * 2), 64);
        const isOutline = row.style === "outline";
        const seen = new Map<string, number>();

        const entries = run.map((name) => {
          const repeat = seen.get(name) ?? 0;

          seen.set(name, repeat + 1);

          return { name, key: `${name}:${repeat}` };
        });

        const half = (
          <span className="flex shrink-0 items-center">
            {entries.map(({ name, key }) => (
              <Fragment key={key}>
                <span className="px-[0.35em] opacity-65">·</span>
                <span>{name}</span>
              </Fragment>
            ))}
          </span>
        );

        return (
          <div
            key={row.top}
            className="pointer-events-none absolute inset-x-0 -translate-y-1/2 overflow-hidden"
            style={{ top: row.top }}
          >
            <m.div
              className="flex w-max items-center text-[11.5cqw] leading-[0.92] font-black tracking-[-0.045em] whitespace-pre uppercase"
              style={
                isOutline
                  ? {
                      color: "transparent",
                      WebkitTextStroke: `1.5px ${withAlpha(strokeColor, 0.52)}`,
                    }
                  : {
                      color: withAlpha(fillColor, 0.78),
                    }
              }
              animate={
                reduceMotion ? undefined : { x: row.reverse ? ["-50%", "0%"] : ["0%", "-50%"] }
              }
              transition={{ duration: row.drift, repeat: Infinity, ease: "linear" }}
            >
              {half}
              {half}
            </m.div>
          </div>
        );
      })}
    </>
  );
}

const WAVE_RIBBON_ROWS = [
  { top: "26%", variant: "tone" as const, drift: 32, reverse: false, offset: 0 },
  { top: "50%", variant: "outlined" as const, drift: 28, reverse: true, offset: 2 },
  { top: "79%", variant: "tone" as const, drift: 36, reverse: false, offset: 4 },
] as const;

/** Builds a smooth periodic sine-wave SVG path across `cycles` periods starting at `startX`. */
function buildWavePath(
  startX: number,
  cycles: number,
  period: number,
  midY: number,
  controlAmplitude: number,
) {
  const parts: string[] = [`M ${startX} ${midY}`];
  const half = period / 2;
  const q = period / 4;

  for (let i = 0; i < cycles; i++) {
    const x0 = startX + i * period;

    parts.push(
      `Q ${x0 + q} ${midY - controlAmplitude} ${x0 + half} ${midY}`,
      `Q ${x0 + half + q} ${midY + controlAmplitude} ${x0 + period} ${midY}`,
    );
  }

  return parts.join(" ");
}

/** Builds a fixed-budget uppercase label run so each periodic wave half fits cleanly without collision. */
function buildWaveHalfText(items: readonly string[], targetChars: number): string {
  const clean: string[] = [];

  for (const item of items) {
    const normalized = item.trim().toUpperCase();

    if (normalized.length > 0) {
      clean.push(normalized.length > 22 ? `${normalized.slice(0, 21).trimEnd()}…` : normalized);
    }
  }

  if (clean.length === 0) return "";

  const parts: string[] = [];
  let total = 0;
  let index = 0;

  while (total < targetChars && index < 24) {
    const segment = `${clean[index % clean.length]}  ·`;
    const nextTotal = total + (parts.length > 0 ? 2 : 0) + segment.length;

    if (parts.length > 0 && nextTotal > targetChars + 4) {
      break;
    }

    parts.push(segment);
    total = nextTotal;
    index += 1;
  }

  return parts.join("  ");
}

/**
 * Undulating risograph wave ribbons carrying uppercase expense names across the poster backdrop.
 * Each SVG holds two identical periodic halves so translating `0% -> -50%` loops seamlessly.
 */
export function ExpenseWaveRibbons({
  items,
  ribbonColor = WRAPPED_TONES.limeDeep,
  inkColor = WRAPPED_TONES.limeDark,
}: {
  items: readonly string[] | undefined;
  ribbonColor?: string;
  inkColor?: string;
}) {
  const rawId = useId();
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  if (!items || items.length === 0) return null;

  // One periodic half = 3 full wave cycles (width 1200, arc length ~1223), repeated twice = 6 cycles (width 2400).
  const period = 400;
  const halfCycles = 3;
  const halfWidth = period * halfCycles;
  const totalWidth = halfWidth * 2;
  const viewHeight = 112;
  const heightCqw = 23;
  const widthCqw = ((totalWidth / viewHeight) * heightCqw).toFixed(2);
  const midY = viewHeight / 2;
  const controlAmplitude = 32;
  const halfArcLength = 1222;
  const fullWaveD = buildWavePath(0, halfCycles * 2, period, midY, controlAmplitude);
  const firstHalfD = buildWavePath(0, halfCycles, period, midY, controlAmplitude);
  const secondHalfD = buildWavePath(halfWidth, halfCycles, period, midY, controlAmplitude);

  return (
    <>
      {WAVE_RIBBON_ROWS.map((row, rowIndex) => {
        const firstPathId = `${svgId(rawId)}-wave-a-${rowIndex}`;
        const secondPathId = `${svgId(rawId)}-wave-b-${rowIndex}`;
        const rotated = rotateTickerItems(items, row.offset);
        const halfText = buildWaveHalfText(rotated, 76);
        const isOutlined = row.variant === "outlined";

        return (
          <div
            key={row.top}
            className="pointer-events-none absolute inset-x-0 -translate-y-1/2 overflow-hidden"
            style={{ top: row.top, height: `${heightCqw}cqw` }}
          >
            <m.svg
              viewBox={`0 0 ${totalWidth} ${viewHeight}`}
              preserveAspectRatio="xMinYMid meet"
              className="h-full max-w-none overflow-visible"
              style={{ width: `${widthCqw}cqw` }}
              aria-hidden="true"
              animate={
                reduceMotion ? undefined : { x: row.reverse ? ["-50%", "0%"] : ["0%", "-50%"] }
              }
              transition={{ duration: row.drift, repeat: Infinity, ease: "linear" }}
            >
              <defs>
                <path id={firstPathId} d={firstHalfD} />
                <path id={secondPathId} d={secondHalfD} />
              </defs>

              {isOutlined ? (
                <>
                  <path
                    d={fullWaveD}
                    fill="none"
                    stroke={withAlpha(inkColor, 0.42)}
                    strokeWidth={44}
                    strokeLinecap="round"
                  />
                  <path
                    d={fullWaveD}
                    fill="none"
                    stroke={lime}
                    strokeWidth={38}
                    strokeLinecap="round"
                  />
                </>
              ) : (
                <path
                  d={fullWaveD}
                  fill="none"
                  stroke={withAlpha(ribbonColor, 0.96)}
                  strokeWidth={42}
                  strokeLinecap="round"
                />
              )}

              <text
                fill={withAlpha(inkColor, isOutlined ? 0.72 : 0.74)}
                fontSize="18"
                fontWeight="900"
                letterSpacing="0.04em"
                dominantBaseline="central"
              >
                <textPath
                  href={`#${firstPathId}`}
                  startOffset="0%"
                  textLength={halfArcLength - 22}
                  lengthAdjust="spacing"
                >
                  {halfText}
                </textPath>
                <textPath
                  href={`#${secondPathId}`}
                  startOffset="0%"
                  textLength={halfArcLength - 22}
                  lengthAdjust="spacing"
                >
                  {halfText}
                </textPath>
              </text>
            </m.svg>
          </div>
        );
      })}
    </>
  );
}

/**
 * Ghosted thermal receipt paper tape running vertically down the poster backdrop, printing
 * numbered group expenses with dotted leaders like an endless cash-register feed.
 */
export function ExpenseReceiptBackdrop({
  items,
  paperColor = WRAPPED_TONES.cobaltDeep,
  inkColor = WRAPPED_TONES.cobaltLight,
}: {
  items: readonly string[] | undefined;
  paperColor?: string;
  inkColor?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;

  if (!items || items.length === 0) return null;

  // Fill one full half taller than the tallest phone viewport (~1300px) so the twin-half
  // `y: 0% -> -50%` marquee is 100% seamlessly circular with zero empty space or jump.
  const rows: Array<{ key: string; code: string; name: string }> = [];
  const minRows = 56;

  while (rows.length < minRows) {
    for (let index = 0; index < items.length; index++) {
      const code = String((rows.length % items.length) + 1).padStart(2, "0");

      rows.push({ key: `${rows.length}-${items[index]}`, code, name: items[index] });
    }
  }

  const block = (
    <div className="flex flex-col">
      {rows.map((row) => (
        <div
          key={row.key}
          className="flex items-baseline gap-2 pb-3 font-mono text-[11px] leading-none font-bold tracking-[0.06em] uppercase"
        >
          <span className="shrink-0 opacity-55">{row.code}</span>
          <span className="max-w-[74%] truncate">{row.name}</span>
          <span
            aria-hidden="true"
            className="min-w-3 flex-1 border-b border-dotted opacity-45"
            style={{ borderColor: inkColor }}
          />
          <span className="shrink-0 opacity-55">••</span>
        </div>
      ))}
    </div>
  );

  return (
    <div
      className="pointer-events-none absolute -top-[10%] right-[4%] h-[122%] w-[64%] overflow-hidden border-x-[2px] border-dashed px-4"
      style={{
        rotate: "4deg",
        backgroundColor: withAlpha(paperColor, 0.72),
        borderColor: withAlpha(inkColor, 0.35),
        color: withAlpha(inkColor, 0.62),
      }}
    >
      <m.div
        className="flex flex-col"
        animate={reduceMotion ? undefined : { y: ["0%", "-50%"] }}
        transition={{ duration: 48, repeat: Infinity, ease: "linear" }}
      >
        {block}
        {block}
      </m.div>
    </div>
  );
}

/** Scattered confetti bits that drift down a little and back. */
export function Confetti({
  colors,
  seed,
  count = 18,
}: {
  colors: string[];
  seed: string;
  count?: number;
}) {
  const reduceMotion = useReducedMotion();
  const random = createWrappedRandom(`confetti:${seed}`);

  const bits = Array.from({ length: count }, (_, index) => ({
    left: `${random() * 100}%`,
    top: `${random() * 100}%`,
    rotate: random() * 360,
    color: colors[index % colors.length],
    form: index % 3,
    duration: 3 + random() * 3,
  }));

  return (
    <>
      {bits.map((bit, index) => (
        <m.span
          key={index}
          className={cn(
            "absolute block",
            bit.form === 0 && "size-2.5 rounded-full",
            bit.form === 1 && "h-1.5 w-3.5",
            bit.form === 2 && "size-3 [clip-path:polygon(50%_0,100%_100%,0_100%)]",
          )}
          style={{ left: bit.left, top: bit.top, backgroundColor: bit.color, rotate: bit.rotate }}
          animate={
            reduceMotion
              ? undefined
              : { y: [0, 10, 0], rotate: [bit.rotate, bit.rotate + 40, bit.rotate] }
          }
          transition={{ duration: bit.duration, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
    </>
  );
}

/** Tiny four-point stars that twinkle. Opacity and scale only. */
export function Twinkles({
  colors,
  seed,
  count = 22,
}: {
  colors: string[];
  seed: string;
  count?: number;
}) {
  const reduceMotion = useReducedMotion();
  const random = createWrappedRandom(`stars:${seed}`);

  const stars = Array.from({ length: count }, (_, index) => ({
    left: `${random() * 100}%`,
    top: `${random() * 70}%`,
    size: 6 + random() * 10,
    color: colors[index % colors.length],
    delay: random() * 2.5,
  }));

  return (
    <>
      {stars.map((star, index) => (
        <m.svg
          key={index}
          viewBox="-10 -10 20 20"
          className="absolute"
          style={{ left: star.left, top: star.top, width: star.size, height: star.size }}
          initial={{ opacity: 0.3 }}
          animate={
            reduceMotion ? { opacity: 0.8 } : { opacity: [0.25, 1, 0.25], scale: [0.8, 1.1, 0.8] }
          }
          transition={
            reduceMotion
              ? { duration: 0 }
              : { duration: 2.6, repeat: Infinity, delay: star.delay, ease: "easeInOut" }
          }
        >
          <path
            d="M0 -10 L2.5 -2.5 L10 0 L2.5 2.5 L0 10 L-2.5 2.5 L-10 0 L-2.5 -2.5 Z"
            fill={star.color}
          />
        </m.svg>
      ))}
    </>
  );
}

// Charts -------------------------------------------------------------------------------

export interface PosterBarDatum {
  key: string | number;
  label: string;
  value: number;
  fill: string;
  /** A tag or sticker riding on top of the bar. */
  badge?: ReactNode;
}

/**
 * Screenprint bars: ink-outlined columns with hard shadows that rise out of the baseline one
 * after another. Each bar slides up inside a clipped track, so its outline never squashes.
 */
export function PosterBars({
  data,
  labelColor,
  className,
  stagger = 0.05,
  delay = 0.3,
  labelClassName,
  headroom = "pt-8",
}: {
  data: PosterBarDatum[];
  labelColor: string;
  className?: string;
  stagger?: number;
  delay?: number;
  labelClassName?: string;
  /** Top padding that keeps tags on the tallest bar inside the chart. */
  headroom?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const max = Math.max(1, ...data.map((datum) => datum.value));

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div
        className={cn(
          "relative flex min-h-0 flex-1 items-end gap-[1.8%] border-b-[3px] border-[#111111] pr-[4px] pl-1",
          headroom,
        )}
      >
        {data.map((datum, index) => {
          const ratio = datum.value === 0 ? 0.025 : Math.min(1, Math.max(datum.value / max, 0.04));
          const barDelay = reduceMotion ? 0 : delay + index * stagger;

          return (
            <div key={datum.key} className="relative h-full min-w-0 flex-1">
              <div className="absolute inset-0 -right-[3px] overflow-hidden pr-[3px]">
                <m.div
                  className={cn(
                    "absolute right-[3px] bottom-0 left-0",
                    INK_OUTLINE,
                    "border-b-0 shadow-[3px_0_0_#111111]",
                  )}
                  style={{
                    height: `${ratio * 100}%`,
                    minHeight: "8px",
                    backgroundColor: datum.fill,
                  }}
                  initial={isStatic ? false : { y: reduceMotion ? "0%" : "104%" }}
                  animate={{ y: "0%" }}
                  transition={reduceMotion ? { duration: 0 } : { ...BAR_SPRING, delay: barDelay }}
                />
              </div>
              {datum.badge ? (
                <div
                  className={cn(
                    "absolute z-10",
                    index === 0
                      ? "left-0"
                      : index === data.length - 1
                        ? "right-0"
                        : "left-1/2 -translate-x-1/2",
                  )}
                  style={{ bottom: `calc(${ratio * 100}% + 6px)` }}
                >
                  {datum.badge}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[1.8%] pr-[4px] pl-1">
        {data.map((datum) => (
          <span
            key={datum.key}
            className={cn(
              "min-w-0 flex-1 text-center font-mono text-sm leading-none font-bold uppercase",
              labelClassName,
            )}
            style={{ color: labelColor }}
          >
            {datum.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A small tilted tag for the top of a bar, scaled down if a translation is long. */
export function BarTag({
  children,
  color,
  textColor,
  tilt = -6,
  delay = 1,
}: {
  children: ReactNode;
  color: string;
  textColor: string;
  tilt?: number;
  delay?: number;
}) {
  const textRef = useRef<HTMLSpanElement>(null);

  useFitText(textRef, {
    contentKey: children,
    maxLines: 1,
    minScale: 0.7,
    minPx: 7.5,
    observeAncestorLevel: 2,
  });

  return (
    <Pop delay={delay} rotate={tilt}>
      <span
        ref={textRef}
        className={cn(
          "block max-w-[min(28cqw,7rem)] overflow-hidden rounded-md px-1.5 py-0.5 text-[10px] leading-none font-black text-ellipsis whitespace-nowrap uppercase",
          INK_OUTLINE,
          INK_SHADOW_SM,
        )}
        style={{ backgroundColor: color, color: textColor }}
      >
        {children}
      </span>
    </Pop>
  );
}

const DIAL = 300;
const DIAL_CENTER = DIAL / 2;
const DIAL_RADIUS = 136;
const DIAL_INNER = 26;
const DIAL_LABEL = DIAL_RADIUS - 18;
const DIAL_SPOKE_MAX = DIAL_LABEL - DIAL_INNER - 24;

/**
 * A 24-hour clock dial: radial activity bars sit inside a precision 24-hour tick ring, while a
 * slender vermilion-tipped clock hand sweeps past the bars to point squarely at the peak hour
 * on the outer rim.
 */
export function HourDial({
  hourCounts,
  peakHour,
  className,
}: {
  hourCounts: number[];
  peakHour: number | null;
  className?: string;
}) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const max = Math.max(1, ...hourCounts);
  const peakAngle = peakHour !== null ? (peakHour / 24) * 360 : 0;

  return (
    <div className={cn("relative aspect-square", className)}>
      <svg
        viewBox={`0 0 ${DIAL + 8} ${DIAL + 8}`}
        className="relative size-full"
        aria-hidden="true"
      >
        {/* Hard risograph drop shadow & paper dial face */}
        <circle cx={DIAL_CENTER + 6} cy={DIAL_CENTER + 6} r={DIAL_RADIUS} fill={ink} />
        <circle
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r={DIAL_RADIUS}
          fill={paper}
          stroke={ink}
          strokeWidth={3}
        />

        {/* Subtle inner guide rings */}
        <circle
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r={DIAL_INNER + DIAL_SPOKE_MAX * 0.55}
          fill="none"
          stroke={withAlpha(ink, 0.08)}
          strokeWidth={1.25}
          strokeDasharray="3 4"
        />
        <circle
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r={DIAL_INNER + DIAL_SPOKE_MAX}
          fill="none"
          stroke={withAlpha(ink, 0.12)}
          strokeWidth={1.25}
        />

        {/* Precision 24-hour outer rim ticks */}
        {hourCounts.map((_, hour) => {
          const isQuarter = hour % 6 === 0;
          const isPeak = hour === peakHour;
          const tickLength = isPeak ? 8 : isQuarter ? 7 : 4;

          return (
            <line
              key={`tick-${hour}`}
              x1={DIAL_CENTER}
              y1={DIAL_CENTER - DIAL_RADIUS + 2}
              x2={DIAL_CENTER}
              y2={DIAL_CENTER - DIAL_RADIUS + 2 + tickLength}
              stroke={isPeak ? vermilion : isQuarter ? ink : withAlpha(ink, 0.32)}
              strokeWidth={isPeak ? 3.5 : isQuarter ? 2.5 : 1.5}
              strokeLinecap="round"
              transform={`rotate(${(hour / 24) * 360} ${DIAL_CENTER} ${DIAL_CENTER})`}
            />
          );
        })}

        {/* Radial hour activity bars (inactive hours stay subtle stubs so peaks read clearly) */}
        {hourCounts.map((count, hour) => {
          const isPeak = hour === peakHour;
          const hasActivity = count > 0;
          const length = hasActivity ? 10 + (count / max) * (DIAL_SPOKE_MAX - 10) : 4;

          return (
            <g key={hour} transform={`rotate(${(hour / 24) * 360} ${DIAL_CENTER} ${DIAL_CENTER})`}>
              {hasActivity ? (
                <m.rect
                  x={DIAL_CENTER - 5}
                  y={DIAL_CENTER - DIAL_INNER - length}
                  width={10}
                  height={length}
                  rx={2.5}
                  fill={isPeak ? lime : hour % 2 === 0 ? cobalt : pink}
                  stroke={ink}
                  strokeWidth={2}
                  style={{ transformBox: "fill-box", transformOrigin: "50% 100%" }}
                  initial={
                    isStatic
                      ? false
                      : { scaleY: reduceMotion ? 1 : 0.1, opacity: reduceMotion ? 0 : 1 }
                  }
                  animate={{ scaleY: 1, opacity: 1 }}
                  transition={
                    isStatic
                      ? { duration: 0 }
                      : reduceMotion
                        ? { duration: 0.2 }
                        : { ...BAR_SPRING, delay: 0.35 + ((hour + 18) % 24) * 0.022 }
                  }
                />
              ) : (
                <circle
                  cx={DIAL_CENTER}
                  cy={DIAL_CENTER - DIAL_INNER - 4}
                  r={2}
                  fill={withAlpha(ink, 0.2)}
                />
              )}
            </g>
          );
        })}

        {/* Cardinal 24-hour clock numerals */}
        {[0, 6, 12, 18].map((hour) => {
          const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
          const radius = DIAL_LABEL;

          return (
            <text
              key={hour}
              x={DIAL_CENTER + Math.cos(angle) * radius}
              y={DIAL_CENTER + Math.sin(angle) * radius}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="13.5"
              fontWeight="800"
              fill={hour === peakHour ? vermilion : ink}
              className="font-mono"
            >
              {String(hour).padStart(2, "0")}
            </text>
          );
        })}

        {/* Sleek Swiss clock hand: translated to dial center with a symmetric bounding circle so
            both fill-box and local-origin rotations pivot on exact (0, 0) across every browser. */}
        {peakHour !== null ? (
          <g transform={`translate(${DIAL_CENTER} ${DIAL_CENTER})`}>
            <m.g
              style={{ transformOrigin: "0px 0px" }}
              initial={isStatic ? false : { rotate: reduceMotion ? peakAngle : 0, opacity: 0 }}
              animate={{ rotate: peakAngle, opacity: 1 }}
              transition={
                isStatic
                  ? { duration: 0 }
                  : reduceMotion
                    ? { duration: 0.2 }
                    : { type: "spring", duration: 1.15, bounce: 0.28, delay: 0.95 }
              }
            >
              {/* Symmetric invisible ring locks the group's fill-box center to exact (0, 0). */}
              <circle cx={0} cy={0} r={DIAL_RADIUS} fill="none" stroke="none" />
              {/* Slender ink shaft + counterweight tail below center */}
              <line
                x1={0}
                y1={16}
                x2={0}
                y2={-(DIAL_RADIUS - 14)}
                stroke={ink}
                strokeWidth={3}
                strokeLinecap="round"
              />
              <circle cx={0} cy={16} r={4.5} fill={ink} />
              {/* Vermilion pointer diamond near the outer rim — clearly beyond every activity bar */}
              <polygon
                points={`0,${-(DIAL_RADIUS - 4)} -6,${-(DIAL_RADIUS - 19)} 0,${-(DIAL_RADIUS - 15)} 6,${-(DIAL_RADIUS - 19)}`}
                fill={vermilion}
                stroke={ink}
                strokeWidth={2}
                strokeLinejoin="round"
              />
            </m.g>
          </g>
        ) : null}

        {/* Center mechanical pivot hub */}
        <circle
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r={11}
          fill={vermilion}
          stroke={ink}
          strokeWidth={2.5}
        />
        <circle cx={DIAL_CENTER} cy={DIAL_CENTER} r={3.5} fill={paper} />
      </svg>
    </div>
  );
}

/** A slow, endless float for hero ornaments. */
export function Float({
  children,
  className,
  distance = 6,
  duration = 3.2,
}: {
  children: ReactNode;
  className?: string;
  distance?: number;
  duration?: number;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <m.div
      className={className}
      animate={reduceMotion ? undefined : { y: [0, -distance, 0] }}
      transition={{ duration, repeat: Infinity, ease: "easeInOut" }}
    >
      {children}
    </m.div>
  );
}
