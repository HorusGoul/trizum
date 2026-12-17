import { Trans } from "@lingui/react/macro";
import { m, useReducedMotion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";
import { getWrappedCountdownParts, type PartyWrappedResult } from "#src/lib/partyWrapped.ts";
import type { Party } from "#src/models/party.ts";
import {
  WRAPPED_INK,
  WRAPPED_TICKER_BANDS,
  withAlpha,
  type WrappedShareCard,
  type WrappedShareSide,
  type WrappedShareVisual,
} from "./wrappedTheme.ts";
import type { WrappedFormatters } from "./wrappedContent.ts";
import {
  Barcode,
  CheckerBand,
  Confetti,
  CountUp,
  DashedRule,
  DottedRow,
  DottedRule,
  Drop,
  ExpensePosterWall,
  ExpenseEditorialIndex,
  ExpenseVerticalColumns,
  FitText,
  Halftone,
  HourDial,
  InkBar,
  InkStamp,
  Pop,
  PosterBars,
  PosterHeadline,
  PosterLayer,
  ReceiptCard,
  ReceiptRows,
  Reveal,
  ScallopBand,
  SpinBurst,
  Squiggle,
  StarburstSticker,
  SunburstRays,
  TicketStub,
  Twinkles,
  WrappedAvatar,
  WrappedTickerBands,
} from "./WrappedVisuals.tsx";
import {
  INK_OUTLINE,
  INK_SHADOW,
  INK_SHADOW_SM,
  WRAPPED_PILL,
  posterTextStyle,
} from "./wrappedInk.ts";
import { WRAPPED_EASE_OUT } from "./wrappedMotion.ts";
import { useWrappedStatic } from "./wrappedStaticContext.ts";

const { paper, ink, vermilion, lime, cobalt, pink } = WRAPPED_INK;

export interface WrappedSlideProps {
  wrapped: PartyWrappedResult;
  card: WrappedShareCard;
  format: WrappedFormatters;
  party: Pick<Party, "name" | "symbol" | "participants">;
  /** `"share"` hides interactive story controls so the exact same slide exports as a static card. */
  variant?: "live" | "share";
  /** Optional clock override for live countdown previewing/testing; defaults to `Date.now`. */
  getNowMs?: () => number;
  onReplay: () => void;
  onShare: () => void;
}

type Visual<K extends WrappedShareVisual["kind"]> = Extract<WrappedShareVisual, { kind: K }>;

function isVisualKind<K extends WrappedShareVisual["kind"]>(
  visual: WrappedShareVisual,
  kind: K,
): visual is Visual<K> {
  return visual.kind === kind;
}

/** Narrows the card's visual to the kind a slide draws; the cards are built per slide. */
function visualOf<K extends WrappedShareVisual["kind"]>(
  card: WrappedShareCard,
  kind: K,
): Visual<K> | null {
  return isVisualKind(card.visual, kind) ? card.visual : null;
}

/** Leaves room under the header and over the bottom bar. */
function SlideFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("relative flex h-full flex-col px-5 pt-2 pb-[5.5rem]", className)}>
      {children}
    </div>
  );
}

function SlideHeading({
  card,
  className,
  maxLines = 3,
}: {
  card: WrappedShareCard;
  className?: string;
  maxLines?: number;
}) {
  return (
    <div className={cn("relative", className)}>
      <PosterHeadline palette={card.palette} maxLines={maxLines}>
        {card.headline}
      </PosterHeadline>
    </div>
  );
}

/** A receipt that says there's nothing to print yet. */
function EmptyReceipt({ children, tilt = -2 }: { children: ReactNode; tilt?: number }) {
  return (
    <Drop tilt={tilt} delay={0.3} className="mt-8">
      <ReceiptCard bodyClassName="px-5 py-5">
        <p className="text-lg leading-snug font-extrabold">{children}</p>
      </ReceiptCard>
    </Drop>
  );
}

function getAvatarId(party: WrappedSlideProps["party"], participantId: string) {
  return party.participants[participantId]?.avatarId;
}

/** Tiny ink-on-lime tag marking the viewer's own entry in group rankings. */
function YouBadge({ children, className }: { children: string; className?: string }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-md border-[1.5px] border-[#111111] px-1.5 py-0.5 font-mono text-[9px] leading-none font-black tracking-tight uppercase",
        className,
      )}
      style={{ backgroundColor: ink, color: lime }}
    >
      {children}
    </span>
  );
}

// 0 · Cover -------------------------------------------------------------------------------

export function CoverSlide({ card, variant = "live" }: WrappedSlideProps) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const visual = visualOf(card, "cover");

  if (!visual) return null;

  return (
    <>
      <PosterLayer>
        <m.div
          className="absolute inset-0"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.65, ease: [0.23, 1, 0.32, 1] }}
        >
          <ScallopBand color={cobalt} drift={14} className="inset-x-0 top-0 h-[10%] rotate-180" />
          <Squiggle
            color={vermilion}
            thickness={16}
            drift={7}
            className="top-[8%] -left-[12%] h-16 w-[124%] -rotate-6"
          />
          <SpinBurst
            color={vermilion}
            outline={paper}
            points={16}
            inner={0.6}
            spin={22}
            direction={-1}
            className="top-[11%] -right-4 size-32"
          />
          <Squiggle
            color={pink}
            drift={8}
            className="bottom-[22%] -left-[12%] h-14 w-[124%] rotate-3"
          />
          <ScallopBand color={cobalt} className="inset-x-0 bottom-0 h-[18%]" drift={13} />
          <SpinBurst
            color={vermilion}
            points={9}
            inner={0.55}
            spin={20}
            className="-right-12 bottom-[7%] size-44"
          />
        </m.div>
      </PosterLayer>

      <SlideFrame className="items-center justify-center text-center">
        <m.p
          className="text-[min(36cqw,21cqh)] leading-[0.78] font-black tracking-[-0.06em] tabular-nums"
          style={{ color: paper, ...posterTextStyle(6, 7) }}
          initial={
            isStatic
              ? false
              : { opacity: 0, y: reduceMotion ? 0 : 60, scale: reduceMotion ? 1 : 1.15 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={
            isStatic
              ? { duration: 0 }
              : reduceMotion
                ? { duration: 0.2 }
                : { type: "spring", duration: 0.75, bounce: 0.34, delay: 0.08 }
          }
        >
          {visual.year}
        </m.p>

        <Pop delay={0.35} rotate={-6} className="relative z-10 -mt-[2cqh] max-w-[92%]">
          <m.span
            className={cn(
              "block max-w-full rounded-2xl border-[3px] border-[#111111] px-4 py-1.5 text-[min(17cqw,10cqh)] leading-[1.02] font-black tracking-[-0.045em] uppercase",
              "shadow-[6px_6px_0_#111111]",
            )}
            style={{ backgroundColor: lime, color: lime, ...posterTextStyle(3, 5) }}
            animate={reduceMotion ? undefined : { y: [0, -4, 0], rotate: [0, 1.2, 0] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut", delay: 0.9 }}
          >
            <FitText as="span" minScale={0.45} className="block overflow-visible px-1 pb-0.5">
              {visual.wordmark}
            </FitText>
          </m.span>
        </Pop>

        <Drop tilt={-4} delay={0.58} className="relative mt-[4cqh] w-[86%]">
          <ReceiptCard bodyClassName="px-5 py-3 pr-14">
            <FitText minPx={10} className="font-mono text-lg leading-tight font-bold uppercase">
              {visual.partyName}
            </FitText>
            <FitText
              minPx={9.5}
              className="mt-0.5 font-mono text-sm leading-tight font-semibold uppercase"
            >
              {`• ${visual.ticket} •`}
            </FitText>
          </ReceiptCard>
          <Pop delay={0.85} rotate={0} className="absolute -top-7 -right-5">
            <span
              aria-hidden="true"
              className="flex size-16 items-center justify-center rounded-[9999px] border-[3px] text-4xl"
              style={{
                backgroundColor: pink,
                borderColor: paper,
                outline: `2px solid ${ink}`,
                filter: "drop-shadow(3px 3px 0 #111111)",
              }}
            >
              <m.span
                className="inline-block"
                initial={isStatic ? false : { rotate: 12 }}
                animate={reduceMotion ? { rotate: 12 } : { rotate: [12, 4, 18, 12] }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 3.2, repeat: Infinity, ease: "easeInOut", delay: 1.2 }
                }
              >
                {visual.symbol}
              </m.span>
            </span>
          </Pop>
        </Drop>

        {variant === "live" ? (
          <m.p
            className="mt-[5cqh] flex max-w-[92%] items-center gap-2 rounded-full border-2 px-4 py-1.5 font-mono text-xs font-bold uppercase"
            style={{ borderColor: paper, color: paper, backgroundColor: ink }}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 1.05, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="truncate">
              <Trans>Tap to start</Trans>
            </span>
            <m.span
              aria-hidden="true"
              className="inline-flex shrink-0"
              animate={reduceMotion ? undefined : { x: [0, 4, 0] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
            >
              <Icon icon="lucide.arrow-right" width={14} height={14} />
            </m.span>
          </m.p>
        ) : null}
      </SlideFrame>
    </>
  );
}

// 1 · Highest and lowest -----------------------------------------------------------------

export function AmountsSlide({ wrapped, card, format }: WrappedSlideProps) {
  const visual = visualOf(card, "amounts");
  const highest = wrapped.amounts.highestExpense;

  if (!visual) return null;

  return (
    <>
      <PosterLayer>
        <SunburstRays
          color={vermilion}
          count={18}
          spin={160}
          className="top-[60%] left-1/2 size-[260cqmax] -translate-x-1/2 -translate-y-1/2"
        />
      </PosterLayer>

      <SlideFrame>
        <PosterHeadline palette={card.palette} className="pr-4">
          {card.headline}
        </PosterHeadline>

        {visual.hero && highest ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col justify-center">
            <div className="relative pb-6">
              <Drop tilt={-3} delay={0.25} className="mr-6">
                <ReceiptCard bodyClassName="flex flex-col items-center px-5 py-4 text-center">
                  <InkStamp delay={0.8} tilt={-3} className="text-[min(8cqw,4.4cqh)]">
                    {visual.hero.stamp}
                  </InkStamp>
                  <FitText
                    as="p"
                    measureText={visual.hero.amount}
                    minScale={0.45}
                    className="mt-3 w-full text-[min(15cqw,8cqh)] leading-none font-black tracking-[-0.055em]"
                  >
                    <CountUp value={highest.totalAmount} format={format.money} delay={0.5} />
                    <span className="sr-only">{visual.hero.amount}</span>
                  </FitText>
                  <DashedRule className="mt-3 w-full" />
                  {visual.hero.lines.map((line) => (
                    <FitText
                      key={line}
                      minPx={8.5}
                      className="w-full font-mono text-[11px] leading-snug font-semibold uppercase"
                    >
                      {line}
                    </FitText>
                  ))}
                  <Barcode seed={visual.hero.amount} className="mt-3 h-8 w-[62%] self-start" />
                </ReceiptCard>
              </Drop>

              {visual.minor ? (
                <Pop delay={1.05} rotate={-6} className="relative z-10 -mt-3 ml-auto max-w-[78%]">
                  <div
                    className={cn("rounded-xl p-[3px]", INK_OUTLINE, INK_SHADOW)}
                    style={{ backgroundColor: lime, color: ink }}
                  >
                    <div className="rounded-lg border-[1.5px] border-[#111111] px-3 py-2">
                      <FitText
                        minPx={9.5}
                        className="text-sm leading-none font-black tracking-tight uppercase"
                      >
                        {`${visual.minor.label} · ${visual.minor.amount}`}
                      </FitText>
                      <FitText minPx={10} className="mt-1 text-base leading-tight font-bold">
                        {visual.minor.title}
                      </FitText>
                    </div>
                  </div>
                  <StarburstSticker
                    color={cobalt}
                    size={34}
                    delay={1.3}
                    className="absolute -top-4 -right-3"
                  />
                </Pop>
              ) : null}
            </div>
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 2 · Your months (separate Paid Most & Owed Most slides) --------------------------------

export function UserMonthsSlide({ card }: WrappedSlideProps) {
  const visual = visualOf(card, "userMonths");

  if (!visual) return null;

  const isPaid = visual.mode === "paid";
  const hasData = visual.bars.some((bar) => bar.value > 0);
  const peakFill = isPaid ? lime : cobalt;
  const stickerFill = isPaid ? cobalt : pink;
  const stickerText = isPaid ? paper : ink;
  const barLabelColor = isPaid ? paper : ink;

  return (
    <>
      <PosterLayer>
        {isPaid ? (
          <ExpensePosterWall items={visual.tickers} />
        ) : (
          <ExpenseVerticalColumns items={visual.tickers} />
        )}
        <Halftone
          color={ink}
          fadeColor={card.palette.canvas}
          origin="100% 0%"
          dot={9}
          className="top-0 right-0 h-[32%] w-[68%]"
        />
        <Halftone
          color={ink}
          fadeColor={card.palette.canvas}
          origin="0% 100%"
          dot={9}
          className="bottom-0 left-0 h-[28%] w-[58%]"
        />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} maxLines={2} />

        {hasData ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col justify-center gap-6">
            <PosterBars
              className="h-[min(32cqh,232px)]"
              headroom="pt-16"
              labelColor={barLabelColor}
              labelClassName="text-[11px]"
              stagger={0.035}
              data={visual.bars.map((bar, index) => ({
                key: index,
                label: bar.label,
                value: bar.value,
                fill: bar.tone === "peak" ? peakFill : paper,
                badge:
                  bar.tone === "peak" && visual.sticker ? (
                    <StarburstSticker
                      color={stickerFill}
                      textColor={stickerText}
                      size={72}
                      tilt={isPaid ? -8 : 8}
                      delay={0.9}
                      fontScale={0.22}
                    >
                      {visual.sticker}
                    </StarburstSticker>
                  ) : undefined,
              }))}
            />

            {visual.ticket ? (
              <Drop tilt={isPaid ? -1.5 : 1.5} delay={0.95}>
                <TicketStub color={paper}>
                  <FitText minPx={9.5} className="font-mono text-xs font-bold uppercase">
                    {visual.ticket}
                  </FitText>
                </TicketStub>
              </Drop>
            ) : null}
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 3 · Group peak month & most active -----------------------------------------------------

export function GroupMonthsSlide({ card, party }: WrappedSlideProps) {
  const visual = visualOf(card, "groupMonths");

  if (!visual) return null;

  const hasData = visual.topActive.length > 0;

  return (
    <>
      <PosterLayer>
        <ExpenseEditorialIndex items={visual.tickers} />
        <Halftone
          color={ink}
          fadeColor={cobalt}
          origin="100% 0%"
          dot={10}
          className="top-0 right-0 h-[34%] w-[68%]"
        />
        <Halftone
          color={ink}
          fadeColor={cobalt}
          origin="0% 100%"
          dot={10}
          className="bottom-0 left-0 h-[36%] w-[72%]"
        />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} maxLines={2} />

        {hasData ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col justify-center gap-5">
            <PosterBars
              className="h-[min(25cqh,192px)]"
              headroom="pt-14"
              labelColor={paper}
              labelClassName="text-[11px]"
              stagger={0.035}
              data={visual.bars.map((bar, index) => ({
                key: index,
                label: bar.label,
                value: bar.value,
                fill: bar.tone === "peak" ? lime : paper,
                badge:
                  bar.tone === "peak" && visual.sticker ? (
                    <StarburstSticker
                      color={pink}
                      size={62}
                      tilt={-8}
                      delay={0.95}
                      fontScale={0.28}
                    >
                      {visual.sticker}
                    </StarburstSticker>
                  ) : undefined,
              }))}
            />

            <Drop tilt={-2} delay={0.95}>
              <ReceiptCard bodyClassName="px-4 py-3">
                <FitText minPx={9} className="font-mono text-[11px] font-bold uppercase">
                  {visual.receiptHeader}
                </FitText>
                <DashedRule />
                <ol className="flex flex-col gap-2">
                  {visual.topActive.map((row, index) => (
                    <li key={`${row.rank}-${row.name}`} className="flex items-center gap-2.5">
                      <span className="min-w-6 shrink-0 font-mono text-xs font-bold tabular-nums">
                        #{row.rank}
                      </span>
                      <WrappedAvatar
                        avatarId={
                          row.participantId ? getAvatarId(party, row.participantId) : undefined
                        }
                        name={row.name}
                        fill={[lime, pink, cobalt][index % 3]}
                        className="size-8 text-xs"
                      />
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <FitText
                          as="span"
                          minPx={10.5}
                          className="min-w-0 text-base font-black tracking-tight uppercase"
                        >
                          {row.name}
                        </FitText>
                        {row.youTag ? <YouBadge>{row.youTag}</YouBadge> : null}
                      </div>
                      <span className="shrink-0 font-mono text-base font-black tabular-nums">
                        {row.value}
                      </span>
                    </li>
                  ))}
                </ol>
              </ReceiptCard>
            </Drop>
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 3b · Year in days — 12 mini-calendars showing group activity ---------------------------

/** Five-step Risograph Cobalt heatmap ramp (0 = empty, 1..4 = light → peak). */
const CALENDAR_HEAT_CELLS = [
  { bg: "rgba(17, 17, 17, 0.09)", border: "transparent" },
  { bg: "#B8C7FF", border: "rgba(17, 17, 17, 0.35)" },
  { bg: "#6E87FF", border: "rgba(17, 17, 17, 0.65)" },
  { bg: "#2648FF", border: "#111111" },
  { bg: "#0B1A6B", border: "#111111" },
] as const;

function getCalendarHeatLevel(count: number, maxDayCount: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;

  if (maxDayCount <= 1) return 3;

  if (maxDayCount === 2) return count === 1 ? 2 : 4;

  if (maxDayCount === 3) return count === 1 ? 1 : count === 2 ? 3 : 4;

  const bucket = Math.ceil((count / maxDayCount) * 4);

  if (bucket <= 1) return 1;

  if (bucket === 2) return 2;

  if (bucket === 3) return 3;

  return 4;
}

export function YearCalendarSlide({ card }: WrappedSlideProps) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const visual = visualOf(card, "yearCalendar");

  if (!visual) return null;

  const hasData = visual.months.some((month) => month.expenseCount > 0);

  return (
    <>
      <PosterLayer>
        <Halftone
          color={vermilion}
          origin="100% 0%"
          dot={9}
          className="top-0 right-0 h-[24%] w-[52%]"
        />
        <Halftone
          color={cobalt}
          origin="0% 100%"
          dot={9}
          className="bottom-0 left-0 h-[22%] w-[48%]"
        />
        <SpinBurst
          color={lime}
          points={14}
          spin={60}
          className="right-[-44px] bottom-[9%] size-28"
        />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} maxLines={2} />

        {hasData ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col justify-center gap-4">
            <Drop tilt={-1} delay={0.2}>
              <div
                className={cn(
                  "overflow-hidden rounded-2xl border-[2.5px] border-[#111111]",
                  INK_SHADOW,
                )}
                style={{ backgroundColor: paper, color: ink }}
              >
                {/* Wall-calendar binding header */}
                <div
                  className="flex items-center justify-between gap-2 border-b-[2.5px] border-[#111111] px-3 py-2"
                  style={{ backgroundColor: lime }}
                >
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1" aria-hidden="true">
                      <span
                        className="size-2 rounded-[9999px] border-[1.5px] border-[#111111]"
                        style={{ backgroundColor: paper }}
                      />
                      <span
                        className="size-2 rounded-[9999px] border-[1.5px] border-[#111111]"
                        style={{ backgroundColor: paper }}
                      />
                    </span>
                    <span className="font-mono text-[10.5px] leading-none font-black tracking-[0.06em] uppercase">
                      {visual.headerLabel}
                    </span>
                  </div>
                  {visual.headerBadge ? (
                    <span
                      className="shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] leading-none font-black uppercase"
                      style={{ backgroundColor: ink, color: lime }}
                    >
                      {visual.headerBadge}
                    </span>
                  ) : null}
                </div>

                {/* 4×3 grid of real Monday-first mini-calendars with GitHub-style intensity */}
                <div className="grid grid-cols-4 gap-x-2.5 gap-y-2.5 p-2.5">
                  {visual.months.map((month, monthIndex) => {
                    const isActiveMonth = month.expenseCount > 0;
                    const blanks = Array.from({ length: month.firstWeekday }, (_, i) => i);
                    const days = Array.from({ length: month.daysInMonth }, (_, i) => i + 1);

                    return (
                      <div key={monthIndex} className="flex flex-col gap-1">
                        <div className="flex items-baseline justify-between gap-0.5">
                          <span
                            className={cn(
                              "font-mono text-[9px] leading-none font-black tracking-[-0.02em] uppercase",
                              isActiveMonth ? "opacity-100" : "opacity-35",
                            )}
                          >
                            {month.label}
                          </span>
                          {isActiveMonth ? (
                            <span
                              className="font-mono text-[8.5px] leading-none font-black tabular-nums"
                              style={{ color: cobalt }}
                            >
                              {month.expenseCount}
                            </span>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-7 gap-[2px]">
                          {blanks.map((blank) => (
                            <span key={`b-${blank}`} className="aspect-square w-full" />
                          ))}
                          {days.map((day) => {
                            const count = month.activeDays[day] ?? 0;
                            const level = getCalendarHeatLevel(count, visual.maxDayCount);
                            const tone = CALENDAR_HEAT_CELLS[level];

                            if (level === 0) {
                              return (
                                <span
                                  key={day}
                                  className="aspect-square w-full rounded-[2px]"
                                  style={{ backgroundColor: tone.bg }}
                                />
                              );
                            }

                            const dayProgress = (monthIndex * 31 + day) / 372;
                            const delay = reduceMotion ? 0 : 0.34 + dayProgress * 0.62;

                            return (
                              <m.span
                                key={day}
                                className="aspect-square w-full rounded-[2px] border"
                                style={{ backgroundColor: tone.bg, borderColor: tone.border }}
                                initial={
                                  isStatic
                                    ? false
                                    : reduceMotion
                                      ? { opacity: 0 }
                                      : { opacity: 0, scale: 0.2 }
                                }
                                animate={{ opacity: 1, scale: 1 }}
                                transition={
                                  isStatic
                                    ? { duration: 0 }
                                    : reduceMotion
                                      ? { duration: 0.15 }
                                      : {
                                          type: "spring",
                                          stiffness: 420,
                                          damping: 24,
                                          delay,
                                        }
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* GitHub-style intensity legend */}
                <div className="flex items-center justify-end gap-1 border-t border-dashed border-[#111111]/25 px-3 py-1.5 font-mono text-[9px] leading-none font-bold uppercase">
                  <span className="mr-0.5 opacity-65">{visual.legendLess}</span>
                  {CALENDAR_HEAT_CELLS.map((cell, index) => (
                    <span
                      key={index}
                      className={cn("size-2.5 rounded-[2px]", index > 0 && "border")}
                      style={{
                        backgroundColor: cell.bg,
                        borderColor: cell.border,
                      }}
                    />
                  ))}
                  <span className="ml-0.5 opacity-65">{visual.legendMore}</span>
                </div>
              </div>
            </Drop>

            {visual.ticket ? (
              <Drop tilt={1.2} delay={0.95}>
                <TicketStub color={lime}>
                  <FitText minPx={9.5} className="font-mono text-xs font-bold uppercase">
                    {visual.ticket}
                  </FitText>
                </TicketStub>
              </Drop>
            ) : null}
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 4 · Partners in crime ------------------------------------------------------------------

export function PartnersSlide({ wrapped, card, party }: WrappedSlideProps) {
  const visual = visualOf(card, "ranking");
  const [top] = wrapped.partners;

  if (!visual) return null;

  const ticketFills = [paper, lime, paper];
  const partnerAvatarFills = [cobalt, ink, cobalt];
  const ticketTilts = [-2, 2, -1.5];

  return (
    <>
      <PosterLayer>
        <CheckerBand className="top-2 -right-24 h-14 w-80 rotate-[35deg]" />
        <Halftone color={ink} origin="0% 100%" dot={9} className="bottom-0 left-0 h-1/3 w-2/3" />
        <SpinBurst color={cobalt} points={10} className="top-[40%] -left-9 size-20" />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} className="pr-14" />
        {visual.subtitle ? (
          <Reveal delay={0.18} distance={8} className="mt-2 pr-14">
            <p className="font-mono text-xs leading-snug font-bold tracking-[0.04em] uppercase opacity-80">
              {visual.subtitle}
            </p>
          </Reveal>
        ) : null}

        {visual.leader && top ? (
          <div className="mt-5 flex min-h-0 flex-1 flex-col justify-center gap-6">
            <div className="relative">
              <Drop tilt={-3} delay={0.25} className="mr-3">
                <ReceiptCard bodyClassName="flex items-center gap-4 px-4 py-4">
                  <WrappedAvatar
                    avatarId={getAvatarId(party, top.participantId)}
                    name={top.name}
                    fill={lime}
                    className="size-[min(20cqw,10cqh)] text-2xl"
                  />
                  <div className="min-w-0 flex-1">
                    <FitText
                      minScale={0.45}
                      className="text-[min(10cqw,5.4cqh)] leading-[0.95] font-black tracking-[-0.045em] uppercase"
                    >
                      {visual.leader.name}
                    </FitText>
                    <FitText
                      minPx={9}
                      className="mt-1.5 font-mono text-[11px] leading-tight font-bold uppercase"
                    >
                      {visual.leader.detail}
                    </FitText>
                  </div>
                </ReceiptCard>
              </Drop>
              <StarburstSticker
                color={lime}
                size={88}
                tilt={12}
                delay={0.85}
                fontScale={0.21}
                className="absolute -top-9 -right-1"
              >
                {visual.leader.badge}
              </StarburstSticker>
            </div>

            {visual.rows.length > 0 ? (
              <ol className="flex flex-col gap-3">
                {visual.rows.slice(0, 3).map((row, index) => (
                  <Drop
                    as="li"
                    key={`${row.rank}-${row.name}`}
                    tilt={ticketTilts[index]}
                    delay={0.75 + index * 0.1}
                    className={index % 2 === 0 ? "mr-8" : "ml-8"}
                  >
                    <TicketStub
                      color={ticketFills[index]}
                      className="flex items-center gap-2.5 py-2"
                    >
                      <span className="shrink-0 font-mono text-sm font-bold">#{row.rank}</span>
                      <WrappedAvatar
                        avatarId={
                          row.participantId ? getAvatarId(party, row.participantId) : undefined
                        }
                        name={row.name}
                        fill={partnerAvatarFills[index % partnerAvatarFills.length]}
                        className="size-7 text-[10px]"
                      />
                      <FitText
                        as="span"
                        minPx={10.5}
                        className="min-w-0 flex-1 text-base font-black tracking-tight uppercase"
                      >
                        {row.name}
                      </FitText>
                      <span className="shrink-0 font-mono text-xs font-bold uppercase tabular-nums">
                        {row.value}
                      </span>
                    </TicketStub>
                  </Drop>
                ))}
              </ol>
            ) : null}
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 4 · Group banker -----------------------------------------------------------------------

const RACE_FILLS = [cobalt, pink, vermilion, paper];

export function BankerSlide({ wrapped, card, format, party }: WrappedSlideProps) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const visual = visualOf(card, "ranking");
  const top = wrapped.payers.at(0);
  const topTimes = top?.timesPaid ?? 0;

  if (!visual) return null;

  return (
    <>
      <PosterLayer>
        <Halftone color={ink} origin="0% 50%" dot={11} className="top-[40%] left-0 h-[22%] w-2/3" />
        <SpinBurst color={cobalt} points={16} spin={50} className="top-[14%] -right-20 size-56" />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} className="pr-12" />

        {visual.leader && top ? (
          <div className="mt-5 flex min-h-0 flex-1 flex-col justify-center gap-6">
            <div className="relative">
              <Drop tilt={2} delay={0.25} className="ml-2">
                <ReceiptCard bodyClassName="flex items-center gap-4 px-4 py-4">
                  <WrappedAvatar
                    avatarId={getAvatarId(party, top.participantId)}
                    name={top.name}
                    className="size-[min(18cqw,9cqh)] text-2xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <FitText
                        minPx={12}
                        className="min-w-0 text-xl leading-none font-black tracking-tight uppercase"
                      >
                        {visual.leader.name}
                      </FitText>
                      {visual.leader.youTag ? <YouBadge>{visual.leader.youTag}</YouBadge> : null}
                    </div>
                    <FitText
                      as="p"
                      measureText={visual.leader.badge}
                      minScale={0.45}
                      className="w-full text-[min(14cqw,7cqh)] leading-[0.95] font-black tracking-[-0.055em]"
                    >
                      <CountUp
                        value={topTimes}
                        format={(value) => `${format.number(value)}×`}
                        delay={0.5}
                      />
                      <span className="sr-only">{visual.leader.badge}</span>
                    </FitText>
                    <FitText
                      minPx={8.5}
                      className="font-mono text-[11px] leading-tight font-bold uppercase"
                    >
                      {visual.leader.detail}
                    </FitText>
                  </div>
                </ReceiptCard>
              </Drop>
              {visual.stamp ? (
                <InkStamp
                  tilt={10}
                  delay={0.95}
                  className="absolute -top-5 right-5 max-w-[60%] bg-[#F6F2E9]/95 text-base"
                >
                  {visual.stamp}
                </InkStamp>
              ) : null}
            </div>

            {visual.rows.length > 0 ? (
              <ol className="flex flex-col gap-3">
                {visual.rows.map((row, index) => {
                  const ratio = Math.min(1, Math.max(row.ratio, 0.06));

                  return (
                    <Reveal
                      as="li"
                      key={`${row.rank}-${row.name}`}
                      delay={0.75 + index * 0.08}
                      distance={10}
                      className="flex items-center gap-2"
                    >
                      <span className="w-[32%] shrink-0">
                        <span
                          className={cn(
                            "inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 align-middle font-mono text-[11px] font-bold uppercase",
                            "border-2 border-[#111111]",
                            INK_SHADOW_SM,
                          )}
                          style={{
                            backgroundColor: row.youTag ? ink : paper,
                            color: row.youTag ? lime : ink,
                          }}
                        >
                          {row.rank > index + 2 ? (
                            <span className="shrink-0 tabular-nums opacity-80">#{row.rank}</span>
                          ) : null}
                          <span className="min-w-0 truncate">{row.name}</span>
                          {row.youTag ? (
                            <span className="shrink-0 opacity-80">· {row.youTag}</span>
                          ) : null}
                        </span>
                      </span>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <div
                          className="relative h-7 shrink-0 overflow-hidden pr-[3px] pb-[3px]"
                          style={{
                            width: `max(18px, calc(${ratio} * (100% - 2.75rem)))`,
                          }}
                        >
                          <m.div
                            className={cn(
                              "absolute top-0 right-[3px] bottom-[3px] left-0 rounded-[3px]",
                              INK_OUTLINE,
                              INK_SHADOW_SM,
                            )}
                            style={{
                              backgroundColor: RACE_FILLS[index % RACE_FILLS.length],
                            }}
                            initial={isStatic ? false : { x: reduceMotion ? "0%" : "-104%" }}
                            animate={{ x: "0%" }}
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : {
                                    type: "spring",
                                    duration: 0.7,
                                    bounce: 0.2,
                                    delay: 0.85 + index * 0.08,
                                  }
                            }
                          />
                        </div>
                        <span className="shrink-0 text-sm font-black tabular-nums">
                          {row.value}
                        </span>
                      </div>
                    </Reveal>
                  );
                })}
              </ol>
            ) : null}
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 5 · Weekdays ---------------------------------------------------------------------------

export function WeekdaysSlide({ card }: WrappedSlideProps) {
  const visual = visualOf(card, "weekdays");

  if (!visual) return null;

  return (
    <>
      <PosterLayer>
        <WrappedTickerBands items={visual.tickers} bands={WRAPPED_TICKER_BANDS.weekdays} />
        <Halftone
          color={ink}
          fadeColor={cobalt}
          origin="100% 0%"
          dot={10}
          className="top-0 right-0 h-[32%] w-[66%]"
        />
        <Halftone
          color={ink}
          fadeColor={cobalt}
          origin="0% 100%"
          dot={10}
          className="bottom-0 left-0 h-[32%] w-[66%]"
        />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} />

        <div className="mt-4 flex min-h-0 flex-1 flex-col justify-center gap-6">
          <PosterBars
            className="h-[min(39cqh,315px)]"
            headroom="pt-20"
            labelColor={paper}
            labelClassName="text-lg"
            stagger={0.06}
            data={visual.bars.map((bar, index) => ({
              key: index,
              label: bar.label,
              value: bar.value,
              fill: bar.tone === "peak" ? lime : paper,
              badge:
                bar.tone === "peak" && visual.sticker ? (
                  <StarburstSticker color={pink} size={78} tilt={-10} delay={1.05} fontScale={0.28}>
                    {visual.sticker}
                  </StarburstSticker>
                ) : undefined,
            }))}
          />

          {visual.ticket.length > 0 ? (
            <Drop tilt={-3} delay={1.1}>
              <TicketStub className="text-center">
                {visual.ticket.map((line) => (
                  <FitText
                    key={line}
                    minPx={9.5}
                    className="font-mono text-[13px] leading-snug font-bold uppercase"
                  >
                    {line}
                  </FitText>
                ))}
              </TicketStub>
            </Drop>
          ) : null}
        </div>
      </SlideFrame>
    </>
  );
}

// 6 · Night owl vs early bird ------------------------------------------------------------

export function ChronotypeSlide({ wrapped, card }: WrappedSlideProps) {
  const visual = visualOf(card, "clock");
  const { chronotype } = wrapped;

  if (!visual) return null;

  const isNight = visual.isNight;
  const [peakTicket, logTicket] = visual.tickets;

  return (
    <>
      <PosterLayer>
        {isNight ? (
          <>
            <Twinkles colors={[lime, pink, paper]} seed="night" />
            <Halftone
              color={cobalt}
              origin="50% 100%"
              dot={11}
              className="-inset-x-[22%] bottom-0 h-[44%]"
            />
            <SpinBurst color={lime} points={10} className="top-[38%] -left-10 size-24" />
            <SpinBurst
              color={pink}
              points={14}
              spin={60}
              direction={-1}
              className="-right-8 bottom-[30%] size-20"
            />
          </>
        ) : (
          <SunburstRays
            color={vermilion}
            count={22}
            spin={200}
            className="top-full left-1/2 size-[260cqmax] -translate-x-1/2 -translate-y-1/2"
          />
        )}
      </PosterLayer>

      <SlideFrame>
        <PosterHeadline palette={card.palette}>{card.headline}</PosterHeadline>

        <div className="mt-4 flex min-h-0 flex-1 flex-col justify-center gap-6">
          <div className="relative mx-auto flex aspect-square h-[min(32cqh,256px)] items-center justify-center">
            <Pop delay={0.2} className="flex size-full items-center justify-center">
              <HourDial
                hourCounts={chronotype.hourCounts}
                peakHour={chronotype.peakHour}
                className="h-full max-w-full"
              />
            </Pop>
            {chronotype.sampleCount > 0 ? (
              <StarburstSticker
                color={pink}
                size={96}
                tilt={10}
                delay={1.35}
                fontScale={0.16}
                className="absolute -top-4 -right-8"
              >
                {visual.sticker}
              </StarburstSticker>
            ) : null}
          </div>

          <div className="flex flex-col gap-3">
            <Drop tilt={-3} delay={1.1} className="mr-8">
              <TicketStub className="text-center">
                <FitText minPx={9.5} className="font-mono text-sm font-bold uppercase">
                  {peakTicket}
                </FitText>
              </TicketStub>
            </Drop>
            <Drop tilt={2} delay={1.2} className="ml-6">
              <TicketStub color={lime} className="text-center">
                <FitText
                  minPx={9}
                  className="font-mono text-[13px] leading-snug font-bold uppercase"
                >
                  {logTicket}
                </FitText>
                {visual.logName ? (
                  <FitText
                    minPx={9}
                    className="mt-0.5 font-mono text-[13px] leading-snug font-bold uppercase"
                  >
                    {visual.logName}
                  </FitText>
                ) : null}
              </TicketStub>
            </Drop>
          </div>
        </div>
      </SlideFrame>
    </>
  );
}

// 7 · Time in the green and in the red ---------------------------------------------------

function BalanceTag({
  side,
  participantId,
  party,
  bar,
  tilt,
  delay,
}: {
  side: WrappedShareSide;
  participantId: string | undefined;
  party: WrappedSlideProps["party"];
  bar: string;
  tilt: number;
  delay: number;
}) {
  return (
    <Drop tilt={tilt} delay={delay} className="mt-3">
      <ReceiptCard bodyClassName="px-4 py-3">
        {side.name ? (
          <>
            <div className="flex items-center gap-3">
              <WrappedAvatar
                avatarId={participantId ? getAvatarId(party, participantId) : undefined}
                name={side.name}
                className="size-12 text-base"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <FitText
                    minPx={11}
                    className="min-w-0 text-lg leading-none font-black tracking-tight uppercase"
                  >
                    {side.name}
                  </FitText>
                  {side.youTag ? <YouBadge>{side.youTag}</YouBadge> : null}
                </div>
                <FitText
                  minScale={0.45}
                  className="text-[min(10cqw,5cqh)] leading-[0.95] font-black tracking-[-0.05em] uppercase"
                >
                  {side.days}
                </FitText>
              </div>
            </div>
            <InkBar ratio={side.ratio} color={bar} delay={delay + 0.4} className="mt-3" />
            <FitText
              minPx={9}
              className="mt-2 font-mono text-[11px] leading-tight font-bold uppercase"
            >
              {side.caption}
            </FitText>
          </>
        ) : (
          <p className="py-2 text-lg leading-tight font-black uppercase">{side.empty}</p>
        )}
      </ReceiptCard>
    </Drop>
  );
}

export function BalancesSlide({ wrapped, card, party }: WrappedSlideProps) {
  const visual = visualOf(card, "duality");
  const { mostTimePositive: positive, mostTimeNegative: negative } = wrapped.balanceTimeline;

  if (!visual) return null;

  const hasSummary = Boolean(visual.yourSummary);
  const splitClass = hasSummary ? "top-[47%]" : "top-1/2";

  return (
    <>
      <PosterLayer>
        <Halftone color={ink} origin="100% 0%" dot={10} className="top-0 right-0 h-1/3 w-1/2" />
        <div
          className={cn("absolute inset-x-0 bottom-0", splitClass)}
          style={{ backgroundColor: vermilion }}
        />
        <svg
          viewBox="0 0 200 10"
          preserveAspectRatio="none"
          className={cn(
            "absolute inset-x-0 h-3 w-full -translate-y-full overflow-visible",
            splitClass,
          )}
        >
          <path
            d={`M0 12 L0 10 ${Array.from({ length: 20 }, (_, i) => `L${i * 10 + 5} 0 L${i * 10 + 10} 10`).join(" ")} L200 12 Z`}
            fill={vermilion}
          />
          <path
            d={`M0 10 ${Array.from({ length: 20 }, (_, i) => `L${i * 10 + 5} 0 L${i * 10 + 10} 10`).join(" ")}`}
            fill="none"
            stroke={ink}
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <Halftone color={ink} origin="0% 100%" dot={10} className="bottom-0 left-0 h-1/4 w-1/2" />
      </PosterLayer>

      <SlideFrame>
        <div
          className={cn(
            "flex min-h-0 basis-0 flex-col justify-center pb-4",
            hasSummary ? "flex-[46]" : "flex-1",
          )}
        >
          <PosterHeadline
            palette={card.palette}
            color={ink}
            shadow={false}
            maxLines={2}
            size="text-[min(10cqw,5.2cqh)]"
            className="pr-12"
          >
            {visual.positive.label}
          </PosterHeadline>
          <BalanceTag
            side={visual.positive}
            participantId={positive?.participantId}
            party={party}
            bar={cobalt}
            tilt={-2}
            delay={0.3}
          />
        </div>
        <div
          className={cn(
            "flex min-h-0 basis-0 flex-col justify-center pt-4",
            hasSummary ? "flex-[54]" : "flex-1",
          )}
        >
          <PosterHeadline
            palette={card.palette}
            color={paper}
            shadow
            delay={0.5}
            maxLines={2}
            size="text-[min(10cqw,5.2cqh)]"
          >
            {visual.negative.label}
          </PosterHeadline>
          <BalanceTag
            side={visual.negative}
            participantId={negative?.participantId}
            party={party}
            bar={ink}
            tilt={2}
            delay={0.65}
          />
          {visual.yourSummary ? (
            <Drop tilt={-1.5} delay={0.95} className="mt-3">
              <TicketStub className="py-1.5 text-center">
                <FitText
                  minPx={9}
                  className="font-mono text-[11.5px] leading-snug font-bold uppercase"
                >
                  {visual.yourSummary}
                </FitText>
              </TicketStub>
            </Drop>
          ) : null}
        </div>
      </SlideFrame>
    </>
  );
}

// 8 · Debts settled ----------------------------------------------------------------------

function CrossGroupBadge({ symbol }: { symbol?: string }) {
  if (symbol) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "relative z-10 flex size-12 shrink-0 items-center justify-center rounded-2xl text-2xl",
          INK_OUTLINE,
        )}
        style={{
          backgroundColor: lime,
          filter: "drop-shadow(2px 2px 0 #111111)",
        }}
      >
        {symbol}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="relative z-10 flex size-12 shrink-0 items-center justify-center"
    >
      <span
        className={cn("absolute inset-1 rounded-xl", INK_OUTLINE)}
        style={{
          backgroundColor: pink,
          transform: "translate(4px, -4px) rotate(8deg)",
        }}
      />
      <span
        className={cn("relative flex size-10 items-center justify-center rounded-xl", INK_OUTLINE)}
        style={{
          backgroundColor: cobalt,
          color: paper,
          filter: "drop-shadow(2px 2px 0 #111111)",
        }}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
        >
          <rect x="3" y="4" width="12" height="14" rx="2" />
          <path d="M9 20h10a2 2 0 0 0 2-2V8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </span>
  );
}

export function SettledSlide({ wrapped, card, format, party }: WrappedSlideProps) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const visual = visualOf(card, "settled");
  const { settlements, balanceTimeline } = wrapped;
  const hasSettlements = settlements.count > 0;
  const biggest = settlements.biggestSettlement;
  const topSettler = settlements.topSettler;

  const heroAmount = hasSettlements ? settlements.totalAmount : balanceTimeline.openTabAmount;
  const slipFromId = hasSettlements ? biggest?.fromId : balanceTimeline.nextPayer?.participantId;
  const slipToId = hasSettlements ? biggest?.toId : balanceTimeline.topCreditor?.participantId;
  const stickerParticipant = hasSettlements ? topSettler : balanceTimeline.nextPayer;

  if (!visual) return null;

  return (
    <>
      <PosterLayer>
        <CheckerBand dark={cobalt} cell={12} className="top-2 -right-24 h-11 w-80 rotate-[35deg]" />
        <SpinBurst color={lime} points={16} shadow className="top-[44%] -right-16 size-40" />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} className="pr-14" maxLines={2} />

        <div className="flex min-h-0 flex-1 flex-col justify-center">
          <div className="flex w-full flex-col items-start">
            <InkStamp tilt={-7} delay={0.5} className="max-w-[96%] text-[min(8cqw,4.4cqh)]">
              {visual.stamp}
            </InkStamp>
            <FitText
              as="p"
              measureText={visual.amount}
              minScale={0.45}
              className="mt-4 w-full text-[min(18cqw,9cqh)] leading-[0.85] font-black tracking-[-0.06em]"
            >
              <CountUp value={heroAmount} format={format.moneyRounded} delay={0.7} />
              <span className="sr-only">{visual.amount}</span>
            </FitText>
            <FitText minPx={10} className="mt-1 w-full font-mono text-sm font-bold uppercase">
              {visual.amountLabel}
            </FitText>
            {visual.yourSummary ? (
              <Reveal delay={0.85} distance={6} className="mt-1.5 w-full">
                <FitText
                  minPx={9.5}
                  className="w-full font-mono text-xs leading-snug font-bold uppercase opacity-65"
                >
                  {visual.yourSummary}
                </FitText>
              </Reveal>
            ) : null}
          </div>

          {visual.flipsRanking ? (
            <div className="relative mt-[min(2.25rem,4.5cqh)] pb-3">
              <Drop tilt={2} delay={0.9}>
                <ReceiptCard bodyClassName={cn("px-4 pt-3", visual.sticker ? "pb-6" : "pb-3")}>
                  <FitText minPx={9} className="font-mono text-[11px] font-bold uppercase">
                    {visual.flipsRanking.label}
                  </FitText>
                  <DashedRule />
                  <ol className="flex flex-col gap-2.5">
                    {visual.flipsRanking.rows.map((row, index) => (
                      <li key={`${row.rank}-${row.name}`} className="flex items-center gap-2.5">
                        <span className="min-w-7 shrink-0 font-mono text-xs font-bold tabular-nums">
                          #{row.rank}
                        </span>
                        <WrappedAvatar
                          avatarId={
                            row.participantId ? getAvatarId(party, row.participantId) : undefined
                          }
                          name={row.name}
                          fill={[cobalt, lime, pink][index % 3]}
                          className="size-8 text-xs"
                        />
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <FitText
                            as="span"
                            minPx={10.5}
                            className="min-w-0 text-base font-black tracking-tight uppercase"
                          >
                            {row.name}
                          </FitText>
                          {row.youTag ? <YouBadge>{row.youTag}</YouBadge> : null}
                        </div>
                        <span className="shrink-0 font-mono text-base font-black tabular-nums">
                          {row.value}
                        </span>
                      </li>
                    ))}
                  </ol>
                </ReceiptCard>
              </Drop>
              {visual.sticker && stickerParticipant ? (
                <Pop delay={1.25} rotate={4} className="absolute right-0 -bottom-4 max-w-[92%]">
                  <span
                    className={cn(
                      "flex max-w-full items-center gap-2 rounded-full py-1 pr-3.5 pl-1",
                      INK_OUTLINE,
                      INK_SHADOW_SM,
                    )}
                    style={{ backgroundColor: pink, color: ink }}
                  >
                    <WrappedAvatar
                      avatarId={getAvatarId(party, stickerParticipant.participantId)}
                      name={stickerParticipant.name}
                      fill={ink}
                      className="size-7 text-[10px]"
                    />
                    <FitText as="span" minPx={9} className="min-w-0 text-xs font-black uppercase">
                      {visual.sticker}
                    </FitText>
                  </span>
                </Pop>
              ) : null}
            </div>
          ) : visual.slip && slipFromId && slipToId ? (
            <div className="relative mt-[min(3rem,6cqh)] pb-3">
              <Drop tilt={2} delay={0.9}>
                <ReceiptCard bodyClassName={cn("px-4 pt-3", visual.sticker ? "pb-6" : "pb-3")}>
                  <div className="flex items-baseline justify-between gap-2">
                    <FitText
                      minPx={9}
                      className="min-w-0 flex-1 font-mono text-[11px] font-bold uppercase"
                    >
                      {visual.slip.label}
                    </FitText>
                    <FitText
                      minPx={11}
                      className="max-w-[52%] shrink-0 text-right font-mono text-base leading-none font-bold"
                    >
                      {visual.slip.amount}
                    </FitText>
                  </div>
                  <DashedRule />
                  <div className="flex items-center">
                    <WrappedAvatar
                      avatarId={getAvatarId(party, slipFromId)}
                      name={visual.slip.fromName}
                      fill={cobalt}
                      className="relative z-10 size-10 text-sm"
                    />
                    <div className="relative -mx-2 h-3 flex-1 overflow-hidden">
                      <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-[3px] border-dotted border-[#111111]" />
                      {reduceMotion ? null : (
                        <m.span
                          className="absolute top-1/2 left-0 h-[9px] w-1/5 -translate-y-1/2 rounded-[9999px] border-2 border-[#111111]"
                          style={{ backgroundColor: lime }}
                          animate={{ x: ["-100%", "500%"] }}
                          transition={{
                            duration: 1.6,
                            repeat: Infinity,
                            ease: "easeInOut",
                            delay: 1.2,
                          }}
                        />
                      )}
                    </div>
                    <WrappedAvatar
                      avatarId={getAvatarId(party, slipToId)}
                      name={visual.slip.toName}
                      fill={lime}
                      className="relative z-10 size-10 text-sm"
                    />
                  </div>
                  <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                    <FitText
                      maxLines={2}
                      minPx={10}
                      className="text-left text-base leading-[1.05] font-black tracking-tight uppercase"
                    >
                      {visual.slip.fromName}
                    </FitText>
                    <span aria-hidden="true" className="text-sm font-black">
                      →
                    </span>
                    <FitText
                      maxLines={2}
                      minPx={10}
                      className="text-right text-base leading-[1.05] font-black tracking-tight uppercase"
                    >
                      {visual.slip.toName}
                    </FitText>
                  </div>
                </ReceiptCard>
              </Drop>
              {visual.sticker && stickerParticipant ? (
                <Pop delay={1.25} rotate={4} className="absolute right-0 -bottom-4 max-w-[92%]">
                  <span
                    className={cn(
                      "flex max-w-full items-center gap-2 rounded-full py-1 pr-3.5 pl-1",
                      INK_OUTLINE,
                      INK_SHADOW_SM,
                    )}
                    style={{ backgroundColor: pink, color: ink }}
                  >
                    <WrappedAvatar
                      avatarId={getAvatarId(party, stickerParticipant.participantId)}
                      name={stickerParticipant.name}
                      fill={ink}
                      className="size-7 text-[10px]"
                    />
                    <FitText as="span" minPx={9} className="min-w-0 text-xs font-black uppercase">
                      {visual.sticker}
                    </FitText>
                  </span>
                </Pop>
              ) : null}
            </div>
          ) : (
            <EmptyReceipt tilt={2}>{visual.empty}</EmptyReceipt>
          )}
        </div>
      </SlideFrame>
    </>
  );
}

// 8b · Cross-group debt transfers --------------------------------------------------------

export function DebtTransfersSlide({ wrapped, card, format, party }: WrappedSlideProps) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const visual = visualOf(card, "debtTransfers");
  const { settlements } = wrapped;

  if (!visual) return null;

  const { flow } = visual;
  const isIncomingOnly = flow.direction === "in";
  const leftNodeLabel = isIncomingOnly ? flow.otherGroupLabel : flow.thisGroupLabel;
  const rightNodeLabel = isIncomingOnly ? flow.thisGroupLabel : flow.otherGroupLabel;

  return (
    <>
      <PosterLayer>
        <CheckerBand
          light={paper}
          dark={pink}
          cell={12}
          className="top-2 -right-24 h-11 w-80 rotate-[35deg]"
        />
        <Halftone color={ink} origin="0% 100%" dot={10} className="bottom-0 left-0 h-1/3 w-2/3" />
        <SpinBurst color={lime} points={16} shadow className="top-[42%] -right-16 size-40" />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} className="pr-14" maxLines={2} />

        {settlements.crossGroupCount > 0 ? (
          <div className="flex min-h-0 flex-1 flex-col justify-center">
            <div className="flex w-full flex-col items-start">
              <InkStamp
                color={lime}
                tilt={-6}
                delay={0.5}
                className="max-w-[96%] text-[min(8cqw,4.4cqh)]"
              >
                {visual.stamp}
              </InkStamp>
              <FitText
                as="p"
                measureText={visual.amount}
                minScale={0.45}
                className="mt-4 w-full text-[min(18cqw,9cqh)] leading-[0.85] font-black tracking-[-0.06em]"
                style={posterTextStyle()}
              >
                <CountUp
                  value={settlements.crossGroupTotalAmount}
                  format={format.moneyRounded}
                  delay={0.7}
                />
                <span className="sr-only">{visual.amount}</span>
              </FitText>
              <FitText minPx={10} className="mt-1.5 w-full font-mono text-sm font-bold uppercase">
                {visual.amountLabel}
              </FitText>
              <Reveal delay={0.85} distance={6} className="mt-1 w-full">
                <FitText
                  minPx={9.5}
                  className="w-full font-mono text-xs leading-snug font-bold uppercase opacity-80"
                >
                  {visual.summary}
                </FitText>
              </Reveal>
            </div>

            <div className="relative mt-[min(2.5rem,5cqh)] pb-2">
              <Drop tilt={2} delay={0.9}>
                <ReceiptCard bodyClassName="px-4 py-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <FitText
                      minPx={9}
                      className="min-w-0 flex-1 font-mono text-[11px] font-bold uppercase"
                    >
                      {flow.label}
                    </FitText>
                    <FitText
                      minPx={10}
                      className="max-w-[52%] shrink-0 text-right font-mono text-sm leading-none font-bold uppercase"
                    >
                      {flow.badge}
                    </FitText>
                  </div>
                  <DashedRule />

                  <div className="flex items-center py-1">
                    <CrossGroupBadge symbol={isIncomingOnly ? undefined : party.symbol} />

                    {flow.direction === "both" ? (
                      <div className="-mx-2 flex flex-1 flex-col gap-2.5">
                        <div className="relative h-3 overflow-hidden">
                          <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-[3px] border-dotted border-[#111111]" />
                          {reduceMotion ? null : (
                            <m.span
                              className="absolute top-1/2 left-0 h-[9px] w-1/4 -translate-y-1/2 rounded-[9999px] border-2 border-[#111111]"
                              style={{ backgroundColor: lime }}
                              animate={{ x: ["-100%", "420%"] }}
                              transition={{
                                duration: 1.7,
                                repeat: Infinity,
                                ease: "easeInOut",
                                delay: 1.1,
                              }}
                            />
                          )}
                        </div>
                        <div className="relative h-3 overflow-hidden">
                          <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-[3px] border-dotted border-[#111111]" />
                          {reduceMotion ? null : (
                            <m.span
                              className="absolute top-1/2 left-0 h-[9px] w-1/4 -translate-y-1/2 rounded-[9999px] border-2 border-[#111111]"
                              style={{ backgroundColor: pink }}
                              animate={{ x: ["420%", "-100%"] }}
                              transition={{
                                duration: 1.7,
                                repeat: Infinity,
                                ease: "easeInOut",
                                delay: 1.9,
                              }}
                            />
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="relative -mx-2 h-4 flex-1 overflow-hidden">
                        <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-[3px] border-dotted border-[#111111]" />
                        {reduceMotion ? null : (
                          <m.span
                            className="absolute top-1/2 left-0 h-[10px] w-1/4 -translate-y-1/2 rounded-[9999px] border-2 border-[#111111]"
                            style={{ backgroundColor: isIncomingOnly ? cobalt : lime }}
                            animate={{ x: ["-100%", "420%"] }}
                            transition={{
                              duration: 1.6,
                              repeat: Infinity,
                              ease: "easeInOut",
                              delay: 1.15,
                            }}
                          />
                        )}
                      </div>
                    )}

                    <CrossGroupBadge symbol={isIncomingOnly ? party.symbol : undefined} />
                  </div>

                  <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                    <FitText
                      maxLines={2}
                      minPx={10}
                      className="text-left text-sm leading-[1.08] font-black tracking-tight uppercase"
                    >
                      {leftNodeLabel}
                    </FitText>
                    <span aria-hidden="true" className="text-sm font-black">
                      {flow.direction === "both" ? "⇄" : "→"}
                    </span>
                    <FitText
                      maxLines={2}
                      minPx={10}
                      className="text-right text-sm leading-[1.08] font-black tracking-tight uppercase"
                    >
                      {rightNodeLabel}
                    </FitText>
                  </div>

                  {flow.inRow && flow.outRow ? (
                    <>
                      <DashedRule />
                      <div className="grid grid-cols-2 gap-2">
                        <div
                          className="rounded-lg border-[1.5px] border-[#111111] px-2.5 py-1.5"
                          style={{ backgroundColor: pink, color: ink }}
                        >
                          <p className="font-mono text-[9.5px] leading-none font-bold uppercase opacity-80">
                            ↙ {flow.inRow.label}
                          </p>
                          <FitText
                            minPx={10}
                            className="mt-1 font-mono text-xs leading-none font-black tabular-nums"
                          >
                            {flow.inRow.value}
                          </FitText>
                        </div>
                        <div
                          className="rounded-lg border-[1.5px] border-[#111111] px-2.5 py-1.5"
                          style={{ backgroundColor: lime, color: ink }}
                        >
                          <p className="font-mono text-[9.5px] leading-none font-bold uppercase opacity-80">
                            ↗ {flow.outRow.label}
                          </p>
                          <FitText
                            minPx={10}
                            className="mt-1 font-mono text-xs leading-none font-black tabular-nums"
                          >
                            {flow.outRow.value}
                          </FitText>
                        </div>
                      </div>
                    </>
                  ) : flow.footer ? (
                    <>
                      <DashedRule />
                      <FitText
                        minPx={9.5}
                        className="text-center font-mono text-[11px] font-bold uppercase opacity-80"
                      >
                        {flow.footer}
                      </FitText>
                    </>
                  ) : null}
                </ReceiptCard>
              </Drop>
            </div>
          </div>
        ) : (
          <EmptyReceipt tilt={2}>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 10 · Grand finale podium ---------------------------------------------------------------

const PODIUM_CREW_CAP = 14;

export function PodiumSlide({ card, party }: WrappedSlideProps) {
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const visual = visualOf(card, "podium");

  if (!visual) return null;

  const first = visual.topThree.find((winner) => winner.rank === 1);
  const second = visual.topThree.find((winner) => winner.rank === 2);
  const third = visual.topThree.find((winner) => winner.rank === 3);

  // Classic podium order: #2 left, #1 tallest center, #3 right.
  const podiumSlots = [
    second
      ? {
          winner: second,
          height: "h-[min(14.5cqh,104px)]",
          fill: cobalt,
          textColor: paper,
          avatarFill: paper,
          delay: 0.45,
          bounce: 0.24,
        }
      : null,
    first
      ? {
          winner: first,
          height: "h-[min(19.5cqh,138px)]",
          fill: lime,
          textColor: ink,
          avatarFill: lime,
          delay: 0.62,
          bounce: 0.34,
        }
      : null,
    third
      ? {
          winner: third,
          height: "h-[min(10.5cqh,76px)]",
          fill: paper,
          textColor: ink,
          avatarFill: cobalt,
          delay: 0.3,
          bounce: 0.2,
        }
      : null,
  ].filter((slot) => slot !== null);

  const visibleCrowd = visual.crowd.slice(0, PODIUM_CREW_CAP);
  const hiddenCrewCount = Math.max(0, visual.crowd.length - visibleCrowd.length);
  const crewFills = [lime, cobalt, paper, ink];

  return (
    <>
      <PosterLayer>
        <Halftone color={ink} origin="100% 0%" dot={10} className="top-0 right-0 h-[23%] w-[56%]" />
        <Halftone color={ink} origin="0% 100%" dot={10} className="bottom-0 left-0 h-1/4 w-1/2" />
        <SpinBurst color={cobalt} points={14} spin={55} className="top-[24%] -left-14 size-32" />
        <Confetti colors={[lime, cobalt, paper, vermilion]} seed={party.name} count={14} />
      </PosterLayer>

      <SlideFrame>
        <SlideHeading card={card} maxLines={2} />

        {podiumSlots.length > 0 ? (
          <div className="mt-3 flex min-h-0 flex-1 flex-col justify-center gap-4">
            {/* Beat 1: Full-crew roll call — everyone who participated during the year. */}
            <div className="flex flex-col items-center gap-2">
              <Reveal delay={0.1} distance={6}>
                <p className="font-mono text-[11px] leading-none font-bold tracking-[0.08em] uppercase">
                  {visual.crewLabel}
                </p>
              </Reveal>
              <div className="flex flex-wrap items-center justify-center px-2">
                {visibleCrowd.map((person, index) => {
                  // Decelerating stagger so even 14+ people land as one wave within ~0.6s.
                  const progress = index / Math.max(1, visibleCrowd.length - 1);
                  const entryDelay = reduceMotion ? 0 : 0.14 + Math.pow(progress, 0.72) * 0.44;

                  return (
                    <m.div
                      key={person.participantId}
                      className={cn("relative -ml-1.5 first:ml-0", person.isYou ? "z-10" : "z-[1]")}
                      initial={
                        isStatic
                          ? false
                          : reduceMotion
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.4, y: 14 }
                      }
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={
                        isStatic
                          ? { duration: 0 }
                          : reduceMotion
                            ? { duration: 0.2 }
                            : { type: "spring", duration: 0.5, bounce: 0.4, delay: entryDelay }
                      }
                    >
                      <WrappedAvatar
                        avatarId={getAvatarId(party, person.participantId)}
                        name={person.name}
                        fill={person.isYou ? lime : crewFills[index % crewFills.length]}
                        className={cn(
                          "size-8 text-[10px]",
                          person.isYou && "ring-2 ring-[#F6F2E9]",
                        )}
                      />
                    </m.div>
                  );
                })}
                {hiddenCrewCount > 0 ? (
                  <m.span
                    className={cn(
                      "relative z-[2] -ml-1.5 flex size-8 items-center justify-center rounded-[9999px] font-mono text-[10px] font-black",
                      INK_OUTLINE,
                    )}
                    style={{ backgroundColor: ink, color: lime }}
                    initial={isStatic ? false : { opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={isStatic ? { duration: 0 } : { duration: 0.3, delay: 0.62 }}
                  >
                    +{hiddenCrewCount}
                  </m.span>
                ) : null}
              </div>
            </div>

            {/* Beat 2: Three-step risograph podium rising in #3 -> #2 -> #1 sequence. */}
            <div className="flex items-end justify-center gap-2.5 border-b-[3px] border-[#111111] px-1 pt-5">
              {podiumSlots.map((slot) => {
                const isWinner = slot.winner.rank === 1;

                return (
                  <div
                    key={slot.winner.participantId}
                    className="flex min-w-0 flex-1 flex-col items-center"
                  >
                    <m.div
                      className="mb-2 flex w-full flex-col items-center gap-1"
                      initial={
                        isStatic
                          ? false
                          : reduceMotion
                            ? { opacity: 0 }
                            : { opacity: 0, y: 24, scale: 0.82 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={
                        isStatic
                          ? { duration: 0 }
                          : reduceMotion
                            ? { duration: 0.2 }
                            : {
                                type: "spring",
                                duration: 0.6,
                                bounce: slot.bounce,
                                delay: slot.delay + 0.12,
                              }
                      }
                    >
                      <div className="relative">
                        <WrappedAvatar
                          avatarId={getAvatarId(party, slot.winner.participantId)}
                          name={slot.winner.name}
                          fill={slot.avatarFill}
                          className={isWinner ? "size-14 text-lg" : "size-11 text-sm"}
                        />
                        {isWinner ? (
                          <StarburstSticker
                            color={vermilion}
                            textColor={paper}
                            size={34}
                            tilt={12}
                            delay={slot.delay + 0.25}
                            fontScale={0.42}
                            className="absolute -top-3 -right-3"
                          >
                            ★
                          </StarburstSticker>
                        ) : null}
                      </div>
                      <div className="flex max-w-full items-center justify-center gap-1">
                        <FitText
                          as="span"
                          minPx={9}
                          className="min-w-0 text-center text-xs leading-tight font-black tracking-tight uppercase"
                        >
                          {slot.winner.name}
                        </FitText>
                        {slot.winner.youTag ? <YouBadge>{slot.winner.youTag}</YouBadge> : null}
                      </div>
                    </m.div>

                    <div className={cn("relative w-full overflow-hidden pr-[3px]", slot.height)}>
                      <m.div
                        className={cn(
                          "absolute inset-0 right-[3px] flex flex-col items-center justify-start rounded-t-lg pt-2.5",
                          INK_OUTLINE,
                          "border-b-0 shadow-[3px_0_0_#111111]",
                        )}
                        style={{ backgroundColor: slot.fill, color: slot.textColor }}
                        initial={isStatic ? false : { y: reduceMotion ? "0%" : "104%" }}
                        animate={{ y: "0%" }}
                        transition={
                          isStatic
                            ? { duration: 0 }
                            : reduceMotion
                              ? { duration: 0.2 }
                              : {
                                  type: "spring",
                                  duration: 0.72,
                                  bounce: slot.bounce,
                                  delay: slot.delay,
                                }
                        }
                      >
                        <span className="text-2xl leading-none font-black tracking-[-0.05em]">
                          #{slot.winner.rank}
                        </span>
                        <FitText
                          as="span"
                          minPx={8.5}
                          className="mt-1.5 max-w-full px-1.5 font-mono text-xs leading-none font-bold tabular-nums opacity-90"
                        >
                          {slot.winner.amountLabel}
                        </FitText>
                      </m.div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Beat 3: Your settled rank ticket. */}
            {visual.yourPosition ? (
              <Drop tilt={-1.5} delay={0.9}>
                <TicketStub className="py-2 text-center">
                  <FitText
                    minPx={9.5}
                    className="font-mono text-[12.5px] leading-snug font-bold uppercase"
                  >
                    {visual.yourPosition}
                  </FitText>
                </TicketStub>
              </Drop>
            ) : null}
          </div>
        ) : (
          <EmptyReceipt>{visual.empty}</EmptyReceipt>
        )}
      </SlideFrame>
    </>
  );
}

// 13b · Countdown (conditional, only while the year is still in progress) -----------------

/** Gravity acceleration for the falling top flap before the bottom flap snaps in (`easeInCubic`). */
const FLAP_FALL_EASE = [0.32, 0, 0.67, 0] as const;
const FLAP_FALL_DURATION = 0.16;
const FLAP_LAND_DURATION = 0.21;

function formatFlipDigits(value: number) {
  return String(value).padStart(2, "0");
}

function FlapDigitHalf({ value, half }: { value: string; half: "top" | "bottom" }) {
  return (
    <span
      className={cn(
        "absolute inset-x-0 flex h-[200%] items-center justify-center px-1 text-center leading-none font-black tracking-[-0.05em] tabular-nums",
        half === "top" ? "top-0" : "bottom-0",
        value.length >= 3 ? "text-[min(8.8cqw,4.6cqh)]" : "text-[min(12.2cqw,6.2cqh)]",
      )}
    >
      {value}
    </span>
  );
}

function SplitFlapUnit({
  value,
  prevValue,
  flipId,
  label,
  accent,
  animateTick,
  isLive,
}: {
  value: string;
  prevValue: string;
  flipId: number;
  label: string;
  accent?: boolean;
  animateTick: boolean;
  isLive: boolean;
}) {
  const tileBg = accent ? lime : paper;
  const [settledFlipId, setSettledFlipId] = useState(0);
  const showFlip = animateTick && flipId > 0 && flipId !== settledFlipId && prevValue !== value;

  return (
    <div className="flex min-w-0 flex-col items-center">
      <div
        className={cn(
          "relative aspect-[0.82] w-full overflow-hidden rounded-[0.65rem]",
          "border-[2.5px] border-[#111111]",
        )}
        style={{ backgroundColor: tileBg, color: ink }}
      >
        {showFlip ? (
          <>
            {/* 1. Static upper half: reveals the incoming digit's top half as the old leaf falls. */}
            <div
              className="absolute inset-x-0 top-0 z-[1] h-1/2 overflow-hidden"
              style={{ backgroundColor: tileBg }}
            >
              <FlapDigitHalf value={value} half="top" />
            </div>

            {/* 2. Static lower half: holds the outgoing bottom half until the new leaf lands. */}
            <div
              className="absolute inset-x-0 bottom-0 z-[1] h-1/2 overflow-hidden"
              style={{ backgroundColor: tileBg }}
            >
              <FlapDigitHalf value={prevValue} half="bottom" />
              <m.div
                key={`cast-${flipId}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: ink }}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.11, 0] }}
                transition={{
                  duration: FLAP_FALL_DURATION + FLAP_LAND_DURATION,
                  times: [0, 0.45, 1],
                  ease: "linear",
                }}
              />
            </div>

            {/* 3. Falling top flap: previous digit folds 0deg → -90deg around the center hinge. */}
            <m.div
              key={`top-${flipId}`}
              className="absolute inset-x-0 top-0 z-[2] h-1/2 overflow-hidden"
              style={{
                backgroundColor: tileBg,
                transformOrigin: "50% 100%",
                transformPerspective: 280,
                backfaceVisibility: "hidden",
              }}
              initial={{ rotateX: 0 }}
              animate={{ rotateX: -90 }}
              transition={{ duration: FLAP_FALL_DURATION, ease: FLAP_FALL_EASE }}
            >
              <FlapDigitHalf value={prevValue} half="top" />
              <m.div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: ink }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.13 }}
                transition={{ duration: FLAP_FALL_DURATION, ease: FLAP_FALL_EASE }}
              />
            </m.div>

            {/* 4. Landing bottom flap: new digit swings 90deg → 0deg and snaps flat on the lower half. */}
            <m.div
              key={`bottom-${flipId}`}
              className="absolute inset-x-0 bottom-0 z-[3] h-1/2 overflow-hidden"
              style={{
                backgroundColor: tileBg,
                transformOrigin: "50% 0%",
                transformPerspective: 280,
                backfaceVisibility: "hidden",
              }}
              initial={{ rotateX: 90 }}
              animate={{ rotateX: 0 }}
              transition={{
                duration: FLAP_LAND_DURATION,
                delay: FLAP_FALL_DURATION,
                ease: WRAPPED_EASE_OUT,
              }}
              onAnimationComplete={() => setSettledFlipId(flipId)}
            >
              <FlapDigitHalf value={value} half="bottom" />
              <m.div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: ink }}
                initial={{ opacity: 0.14 }}
                animate={{ opacity: 0 }}
                transition={{
                  duration: FLAP_LAND_DURATION,
                  delay: FLAP_FALL_DURATION,
                  ease: WRAPPED_EASE_OUT,
                }}
              />
            </m.div>
          </>
        ) : (
          <div className="relative z-[1] flex size-full items-center justify-center">
            <m.span
              key={isLive && !animateTick && flipId > 0 ? flipId : "static"}
              initial={isLive && !animateTick && flipId > 0 ? { opacity: 0.45 } : false}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className={cn(
                "absolute inset-0 flex items-center justify-center px-1 text-center leading-none font-black tracking-[-0.05em] tabular-nums",
                value.length >= 3 ? "text-[min(8.8cqw,4.6cqh)]" : "text-[min(12.2cqw,6.2cqh)]",
              )}
            >
              {value}
            </m.span>
          </div>
        )}

        {/*
          Keep the hinge crease + pins on one stable compositor layer in live mode so they
          never promote/demote across 3D flap ticks inside the tilted board.
        */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[4]"
          style={animateTick ? { transform: "translateZ(0)" } : undefined}
        >
          <span
            className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2"
            style={{
              background: `linear-gradient(to bottom, rgba(17,17,17,0) 0%, rgba(17,17,17,0.04) 28%, rgba(17,17,17,0.18) 45%, ${withAlpha(tileBg, 0.28)} 50%, rgba(17,17,17,0.14) 56%, rgba(17,17,17,0.03) 74%, rgba(17,17,17,0) 100%)`,
            }}
          />
          <span
            className="absolute top-1/2 -left-[1px] h-3 w-[4px] -translate-y-1/2 rounded-r-[2px] border-[1.5px] border-l-0 border-[#111111]"
            style={{ backgroundColor: paper }}
          />
          <span
            className="absolute top-1/2 -right-[1px] h-3 w-[4px] -translate-y-1/2 rounded-l-[2px] border-[1.5px] border-r-0 border-[#111111]"
            style={{ backgroundColor: paper }}
          />
        </div>
      </div>

      <FitText
        as="span"
        minPx={8}
        className="mt-1.5 max-w-full font-mono text-[10.5px] font-bold tracking-[0.1em] uppercase"
        style={{ color: ink }}
      >
        {label}
      </FitText>
    </div>
  );
}

export function CountdownSlide({
  card,
  format,
  variant = "live",
  getNowMs = Date.now,
}: WrappedSlideProps) {
  const visual = visualOf(card, "countdown");
  const isStatic = useWrappedStatic();
  const reduceMotion = useReducedMotion() || isStatic;
  const shouldTick = variant === "live" && !isStatic;
  const yearEndsAtMs = visual?.yearEndsAtMs ?? 0;
  const capturedAtMs = visual?.capturedAtMs ?? 0;
  const clockKey = `${yearEndsAtMs}:${shouldTick ? "live" : capturedAtMs}`;

  const [tick, setTick] = useState(() => {
    const initialNowMs = shouldTick ? getNowMs() : capturedAtMs;
    const initial = getWrappedCountdownParts(yearEndsAtMs, initialNowMs);

    return {
      key: clockKey,
      current: initial,
      prev: initial,
      flipIds: { days: 0, hours: 0, minutes: 0, seconds: 0 },
    };
  });

  useEffect(() => {
    if (!shouldTick) return;

    const syncClock = () => {
      const next = getWrappedCountdownParts(yearEndsAtMs, getNowMs());

      setTick((state) => {
        if (state.key !== clockKey) {
          return {
            key: clockKey,
            current: next,
            prev: next,
            flipIds: { days: 0, hours: 0, minutes: 0, seconds: 0 },
          };
        }

        const daysChanged = next.days !== state.current.days;
        const hoursChanged = next.hours !== state.current.hours;
        const minutesChanged = next.minutes !== state.current.minutes;
        const secondsChanged = next.seconds !== state.current.seconds;
        const completeChanged = next.isComplete !== state.current.isComplete;

        if (
          !daysChanged &&
          !hoursChanged &&
          !minutesChanged &&
          !secondsChanged &&
          !completeChanged
        ) {
          return state;
        }

        return {
          key: clockKey,
          current: next,
          prev: state.current,
          flipIds: {
            days: state.flipIds.days + (daysChanged ? 1 : 0),
            hours: state.flipIds.hours + (hoursChanged ? 1 : 0),
            minutes: state.flipIds.minutes + (minutesChanged ? 1 : 0),
            seconds: state.flipIds.seconds + (secondsChanged ? 1 : 0),
          },
        };
      });
    };

    syncClock();

    const timer = window.setInterval(syncClock, 200);

    return () => window.clearInterval(timer);
  }, [shouldTick, yearEndsAtMs, clockKey, getNowMs]);

  if (!visual) return null;

  const fallbackParts = getWrappedCountdownParts(
    yearEndsAtMs,
    shouldTick ? getNowMs() : capturedAtMs,
  );

  const activeTick =
    shouldTick && tick.key === clockKey
      ? tick
      : {
          current: fallbackParts,
          prev: fallbackParts,
          flipIds: { days: 0, hours: 0, minutes: 0, seconds: 0 },
        };

  const parts = activeTick.current;
  const prevParts = activeTick.prev;
  const progressRatio = parts.isComplete ? 1 : visual.elapsedPercent / 100;
  const animateTick = shouldTick && !reduceMotion;

  const units = [
    {
      key: "days",
      value: formatFlipDigits(parts.days),
      prevValue: formatFlipDigits(prevParts.days),
      flipId: activeTick.flipIds.days,
      label: visual.unitLabels.days,
      accent: true,
    },
    {
      key: "hours",
      value: formatFlipDigits(parts.hours),
      prevValue: formatFlipDigits(prevParts.hours),
      flipId: activeTick.flipIds.hours,
      label: visual.unitLabels.hours,
    },
    {
      key: "minutes",
      value: formatFlipDigits(parts.minutes),
      prevValue: formatFlipDigits(prevParts.minutes),
      flipId: activeTick.flipIds.minutes,
      label: visual.unitLabels.minutes,
    },
    {
      key: "seconds",
      value: formatFlipDigits(parts.seconds),
      prevValue: formatFlipDigits(prevParts.seconds),
      flipId: activeTick.flipIds.seconds,
      label: visual.unitLabels.seconds,
    },
  ];

  return (
    <>
      <PosterLayer>
        <Halftone color={ink} origin="100% 0%" dot={9} className="top-[3%] -right-8 h-[34%] w-52" />
        <SpinBurst
          color={cobalt}
          points={12}
          inner={0.56}
          spin={64}
          className="-bottom-14 -left-14 size-44"
        />
        {COUNTDOWN_SPARKLES.map((sparkle) => (
          <svg
            key={`${sparkle.top}-${sparkle.left ?? sparkle.right}`}
            viewBox="-10 -10 20 20"
            className="absolute"
            style={{
              top: sparkle.top,
              left: sparkle.left,
              right: sparkle.right,
              width: sparkle.size,
              height: sparkle.size,
            }}
          >
            <path
              d="M0 -9 L0 9 M-7.8 -4.5 L7.8 4.5 M7.8 -4.5 L-7.8 4.5"
              stroke={pink}
              strokeWidth={3}
              strokeLinecap="round"
            />
          </svg>
        ))}
      </PosterLayer>

      <SlideFrame className="items-center pb-[5.25rem]">
        <div className="flex w-full flex-col items-center pt-4 text-center">
          <PosterHeadline
            palette={card.palette}
            size="text-[min(12.2cqw,6.8cqh)]"
            maxLines={2}
            className="max-w-[96%] text-center"
          >
            {parts.isComplete ? visual.completeTitle : card.headline}
          </PosterHeadline>
        </div>

        <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-5">
          <Drop tilt={-1.5} delay={0.14} className="w-[96%]">
            <div
              className={cn(
                "rounded-[1.25rem] border-[3px] border-[#111111] p-3.5",
                "shadow-[6px_6px_0_#111111]",
              )}
              style={{ backgroundColor: paper, color: ink }}
            >
              <div className="grid grid-cols-4 gap-2">
                {units.map((unit) => (
                  <SplitFlapUnit
                    key={unit.key}
                    value={unit.value}
                    prevValue={unit.prevValue}
                    flipId={unit.flipId}
                    label={unit.label}
                    accent={unit.accent}
                    animateTick={animateTick}
                    isLive={shouldTick}
                  />
                ))}
              </div>

              <div className="mt-3.5">
                <InkBar
                  ratio={progressRatio}
                  color={lime}
                  track={paper}
                  delay={0.35}
                  className="h-[1.35rem]"
                />
                <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono text-[11px] font-bold tracking-[0.06em] uppercase">
                  <FitText as="span" minPx={8.5} className="min-w-0">
                    {visual.dayOfYearLabel}
                  </FitText>
                  <span className="shrink-0 tabular-nums">
                    {parts.isComplete ? format.percent(100) : visual.elapsedPercentLabel}
                  </span>
                </div>
              </div>
            </div>
          </Drop>

          <Reveal delay={0.48} distance={10} className="w-[92%]">
            <TicketStub className="py-3 text-center">
              <FitText
                minPx={10}
                className="text-[14px] leading-tight font-black tracking-[-0.02em] uppercase"
              >
                {parts.isComplete ? visual.completeTitle : visual.ticketTitle}
              </FitText>
              <div className="mt-1 flex items-center justify-center gap-1.5 font-mono text-[10px] font-bold tracking-[0.04em] uppercase">
                <span aria-hidden="true" style={{ color: pink }}>
                  ★
                </span>
                <FitText as="span" minPx={8.5} className="min-w-0">
                  {parts.isComplete ? visual.completeSubtitle : visual.ticketSubtitle}
                </FitText>
              </div>
            </TicketStub>
          </Reveal>
        </div>
      </SlideFrame>
    </>
  );
}

const COUNTDOWN_SPARKLES: Array<{
  top: string;
  left?: string;
  right?: string;
  size: number;
}> = [
  { top: "36%", right: "10%", size: 12 },
  { top: "73%", right: "8%", size: 18 },
  { top: "79%", left: "8%", size: 10 },
];

// 14 · Summary ---------------------------------------------------------------------------

export function SummarySlide({
  card,
  party,
  variant = "live",
  onReplay,
  onShare,
}: WrappedSlideProps) {
  const visual = visualOf(card, "summary");

  if (!visual) return null;

  return (
    <>
      <PosterLayer>
        <Halftone
          color={lime}
          origin="50% 0%"
          dot={8}
          className="top-[10%] -right-10 h-[48%] w-52 rounded-t-full"
        />
        <SpinBurst color={lime} points={14} className="top-[7%] -left-12 size-36" />
        <SpinBurst
          color={lime}
          points={18}
          spin={60}
          direction={-1}
          className="top-[42%] -left-16 size-36"
        />
        <SpinBurst color={vermilion} points={12} className="top-[52%] -right-14 size-40" />
        <div
          className="absolute top-[64%] -left-12 size-24 rounded-full"
          style={{ backgroundColor: pink }}
        />
        <Confetti colors={[pink, lime, vermilion]} seed={party.name} />
      </PosterLayer>

      <SlideFrame className="pb-[4.75rem]">
        <div className="relative flex min-h-0 flex-1 flex-col justify-center">
          <Drop tilt={-1.5} delay={0.1} className="relative mx-auto w-[92%]">
            <ReceiptCard teeth={28} bodyClassName="px-5 py-5">
              <FitText
                minPx={9.5}
                className="text-center font-mono text-[14px] font-bold uppercase"
              >
                {visual.title}
              </FitText>
              <FitText
                minPx={9}
                className="mt-0.5 text-center font-mono text-[12.5px] font-medium uppercase"
              >
                {visual.partyName}
              </FitText>
              <DottedRule className="my-3" />
              <ReceiptRows
                contentKey={visual.rows.map((row) => `${row.label}:${row.value}`).join("|")}
                className="flex flex-col gap-[min(0.7rem,1.25cqh)] text-[13px] font-semibold"
              >
                {visual.rows.map((row, index) => (
                  <Reveal key={row.label} delay={0.35 + index * 0.07} distance={6}>
                    <DottedRow label={row.label} value={row.value} />
                  </Reveal>
                ))}
              </ReceiptRows>
              <DottedRule className="my-3" />
              <Reveal
                delay={0.8}
                distance={6}
                className="flex items-baseline justify-between gap-3 py-1"
              >
                <FitText
                  as="span"
                  minPx={11}
                  className="min-w-0 flex-1 text-lg leading-none font-black tracking-tight uppercase"
                >
                  {visual.total.label}
                </FitText>
                <FitText
                  as="span"
                  minPx={14}
                  className="max-w-[52%] shrink-0 text-right text-[min(7.5cqw,4cqh)] leading-none font-black tracking-[-0.04em]"
                >
                  {visual.total.value}
                </FitText>
              </Reveal>
              <DottedRule className="my-3" />
              <Barcode seed={visual.title} className="mt-2 h-[min(3.8rem,7.2cqh)]" />
              <FitText
                minPx={8.5}
                className="mt-2 text-center font-mono text-[10.5px] font-semibold uppercase"
              >
                {visual.footer}
              </FitText>
            </ReceiptCard>

            <InkStamp
              tilt={-12}
              delay={1.1}
              className="absolute bottom-[3.3rem] -left-3 max-w-[70%] bg-[#F6F2E9]/95 text-base"
            >
              {visual.stamp}
            </InkStamp>
            <Pop delay={1.3} rotate={8} className="absolute -top-6 -right-5 max-w-[38%]">
              <span
                className={cn(
                  "flex max-w-full flex-col items-center rounded-2xl px-3 py-1.5 leading-none font-black uppercase",
                  "border-[3px] border-[#111111]",
                  INK_SHADOW_SM,
                )}
                style={{ backgroundColor: lime, color: ink }}
              >
                <FitText as="span" minPx={16} className="max-w-full text-3xl tracking-[-0.05em]">
                  {visual.sticker.value}
                </FitText>
                <FitText as="span" minPx={8.5} className="max-w-full text-xs">
                  {visual.sticker.label}
                </FitText>
              </span>
            </Pop>
          </Drop>
        </div>

        {variant === "live" ? (
          <Reveal delay={1} distance={10} className="mt-5 flex gap-3">
            <Button
              color="transparent"
              className={cn("min-w-0 flex-1 gap-1.5 px-3", WRAPPED_PILL.paper)}
              onPress={onShare}
            >
              <Icon icon="lucide.share" width={18} height={18} className="shrink-0" />
              <FitText as="span" minPx={11} className="min-w-0">
                <Trans>Share receipt</Trans>
              </FitText>
            </Button>
            <Button
              color="transparent"
              className={cn("min-w-0 flex-1 gap-1.5 px-3", WRAPPED_PILL.paper)}
              onPress={onReplay}
            >
              <Icon icon="lucide.rotate-ccw" width={18} height={18} className="shrink-0" />
              <FitText as="span" minPx={11} className="min-w-0">
                <Trans>Replay</Trans>
              </FitText>
            </Button>
          </Reveal>
        ) : null}
      </SlideFrame>
    </>
  );
}
