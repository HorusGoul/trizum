import { endOfWeek, getLocalTimeZone, startOfWeek, today } from "@internationalized/date";
import type { CalendarDate } from "@internationalized/date";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { LazyMotion, domAnimation, m as motion, useReducedMotion } from "motion/react";
import { Plural, Trans } from "@lingui/react/macro";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import { CurrencyText } from "#src/components/CurrencyText.js";
import { useFeatureFlag } from "#src/hooks/useFeatureFlag.ts";
import { useMediaFile } from "#src/hooks/useMediaFile.ts";
import { useCurrentParty } from "#src/hooks/useParty.js";
import { useScrollRestoration } from "#src/hooks/useScrollRestoration.ts";
import { useMultipleSuspenseDocument } from "#src/lib/automerge/suspense-hooks.js";
import {
  calculatePartyStats,
  getPartyStatsAvailablePastYears,
  getPartyStatsDateBounds,
  type PartyStatsParticipantStat,
  type PartyStatsTimeframe,
} from "#src/lib/partyStats.ts";
import {
  DEFAULT_PARTY_SYMBOL,
  type PartyExpenseChunk,
  type PartyParticipant,
} from "#src/models/party.js";
import { LATEST_WRAPPED_EDITION, LATEST_WRAPPED_YEAR } from "#src/components/wrapped/editions.ts";
import { CardLink } from "@trizum/ui/CardLink";
import { Avatar } from "@trizum/ui/Avatar";
import { Button } from "@trizum/ui/Button";
import {
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  CalendarHeading,
  RangeCalendar,
} from "@trizum/ui/Calendar";
import { Icon } from "@trizum/ui/Icon";
import { Popover, PopoverDialog, PopoverTrigger } from "@trizum/ui/Popover";
import { RowButton } from "@trizum/ui/RowButton";
import {
  Select,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectSurface,
  SelectListBox,
} from "@trizum/ui/Select";
import { cn } from "@trizum/ui/utils";
import { Suspense, startTransition, useState, type ComponentProps, type RefObject } from "react";

interface PartyStatsViewProps {
  scrollElementRef: RefObject<HTMLDivElement | null>;
}

interface StatsTimeframeOption {
  id: PartyStatsTimeframeKey;
  label: string;
}

interface StatsParticipantRowProps {
  avatarId?: PartyParticipant["avatarId"] | null;
  currency: ComponentProps<typeof CurrencyText>["currency"];
  participant: PartyStatsParticipantStat;
  option?: number;
  totalSpent: number;
  rank?: number;
  compactAmount?: string;
}

interface StatsCustomRange {
  start: CalendarDate;
  end: CalendarDate;
}

interface CompactRangePickerProps {
  value: StatsCustomRange;
  onChange: (value: StatsCustomRange) => void;
}

type PartyStatsTimeframeKey =
  | "all-time"
  | "current-year"
  | "current-month"
  | "custom-range"
  | `year:${number}`;

export function PartyStatsView({ scrollElementRef }: PartyStatsViewProps) {
  return (
    <Suspense
      fallback={
        <output className="block p-4 text-center">
          <Trans>Loading stats…</Trans>
        </output>
      }
    >
      <PartyStatsContent scrollElementRef={scrollElementRef} />
    </Suspense>
  );
}

function PartyStatsContent({ scrollElementRef }: PartyStatsViewProps) {
  const { party } = useCurrentParty();
  const { i18n } = useLingui();

  const chunkDocuments = useMultipleSuspenseDocument<PartyExpenseChunk>(
    party.chunkRefs.map((chunkRef) => chunkRef.chunkId),
    { required: true },
  );

  const expenses = chunkDocuments.flatMap(({ doc }) => doc.expenses);
  const timezone = getLocalTimeZone();
  const now = today(timezone).toDate(timezone);
  const pastYears = getPartyStatsAvailablePastYears({ expenses, now });
  const [timeframeKey, setTimeframeKey] = useState<PartyStatsTimeframeKey>("all-time");

  const [customRange, setCustomRange] = useState<StatsCustomRange>(() =>
    getDefaultCustomRange({
      locale: i18n.locale,
      timezone,
    }),
  );

  const timeframeOptions: StatsTimeframeOption[] = [
    { id: "all-time", label: t`All time` },
    { id: "current-month", label: t`Current month` },
    { id: "current-year", label: t`Current year` },
    ...pastYears.map((year) => ({
      id: `year:${year}` as const,
      label: String(year),
    })),
    {
      id: "custom-range",
      label: t({
        comment: "Timeframe option on the party stats screen for choosing any start and end dates",
        message: "Custom range",
      }),
    },
  ];

  const selectedTimeframeKey = timeframeOptions.some((option) => option.id === timeframeKey)
    ? timeframeKey
    : "all-time";

  const timeframe = getStatsTimeframe(selectedTimeframeKey, customRange, timezone);

  const stats = calculatePartyStats({
    expenses,
    participants: party.participants,
    timeframe,
    now,
  });

  const leaderboard = stats.ranking;
  const duplicateNumbers = getDuplicateParticipantNumbers(Object.values(party.participants));
  const formattedTotal = formatCurrencyAmount(stats.totalSpent, party.currency, "$0.00");

  const showPodium = leaderboard.length > 1;

  // Budget for two or three columns on a 320px phone at 12px minimum type.
  const compactPodium =
    showPodium &&
    leaderboard
      .slice(0, 3)
      .some(
        (participant) =>
          formatCurrencyAmount(participant.totalSpent, party.currency, "$0.00").length >
          (leaderboard.length === 2 ? 18 : 12),
      );

  const compactFormatter = compactPodium
    ? new Intl.NumberFormat(i18n.locale, {
        notation: "compact",
        maximumSignificantDigits: 3,
        style: "currency",
        currency: party.currency,
        currencyDisplay: "narrowSymbol",
      })
    : null;

  const bounds = getPartyStatsDateBounds(expenses);
  const hasAnyTrackedExpense = bounds !== null;

  const period =
    selectedTimeframeKey === "all-time" && bounds
      ? formatRangeLabel(bounds.start, bounds.end, i18n.locale)
      : selectedTimeframeKey === "current-month"
        ? i18n.date(now, { month: "long", year: "numeric" })
        : selectedTimeframeKey === "current-year"
          ? now.getFullYear()
          : null;

  const wrappedEnabled = useFeatureFlag(LATEST_WRAPPED_EDITION.flag);

  useScrollRestoration({
    cacheKey: `party-${party.id}-stats`,
    scrollElementRef,
  });

  return (
    <div className="isolate container flex flex-col gap-5 px-4 pt-3 pb-24">
      {wrappedEnabled ? <WrappedBanner partyId={party.id} symbol={party.symbol} /> : null}

      <section className="flex flex-col items-center gap-1 px-1 pb-3 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-1">
          <h2 className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
            <Trans>Total spent</Trans>
          </h2>
          <Select<StatsTimeframeOption>
            aria-label={t({
              comment: "Label for the timeframe filter on the party stats screen",
              message: "Timeframe",
            })}
            className="max-w-full"
            selectedKey={selectedTimeframeKey}
            onSelectionChange={(nextTimeframe) => {
              if (!nextTimeframe) {
                return;
              }

              startTransition(() => {
                // SAFETY: The selected key passed the timeframe lookup above; React Aria widens the declared item keys.
                setTimeframeKey(nextTimeframe as PartyStatsTimeframeKey);
              });
            }}
          >
            <SelectTrigger className="text-accent-600 dark:text-accent-400 h-11 gap-1 rounded-full bg-transparent px-1 font-semibold dark:bg-transparent [&>svg]:text-current">
              <SelectValue />
            </SelectTrigger>
            <SelectSurface label={t`Timeframe`} className="min-w-56" placement="bottom">
              <SelectListBox items={timeframeOptions}>
                {(option) => (
                  <SelectItem key={option.id} value={option} textValue={option.label}>
                    {option.label}
                  </SelectItem>
                )}
              </SelectListBox>
            </SelectSurface>
          </Select>
        </div>

        {selectedTimeframeKey === "custom-range" ? (
          <CompactRangePicker
            value={customRange}
            onChange={(nextRange) => {
              startTransition(() => {
                setCustomRange(nextRange);
              });
            }}
          />
        ) : null}
        <div aria-live="polite" aria-atomic="true" className="w-full space-y-1">
          <span
            className={cn(
              "block font-semibold tracking-tight wrap-anywhere",
              formattedTotal.length > 18
                ? "text-xl"
                : formattedTotal.length > 14
                  ? "text-2xl"
                  : formattedTotal.length > 11
                    ? "text-3xl"
                    : "text-[2.5rem] leading-tight",
            )}
          >
            {/* Allow a line break before the currency instead of inside its code. */}
            {formattedTotal.replace("\u00a0", " ")}
          </span>
          <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-neutral-600 max-[365px]:flex-col dark:text-neutral-400">
            <span>
              <Plural value={stats.totalExpenseCount} one="# expense" other="# expenses" />
            </span>
            {period && (
              <span>
                <span className="max-[365px]:hidden">· </span>
                {period}
              </span>
            )}
          </div>
        </div>
      </section>

      {stats.totalExpenseCount === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
          <h2 className="text-lg font-semibold">
            {hasAnyTrackedExpense ? (
              <Trans>No expenses in this period</Trans>
            ) : (
              <Trans>No spending stats yet</Trans>
            )}
          </h2>
          {hasAnyTrackedExpense ? (
            <Button color="neutral" onPress={() => setTimeframeKey("all-time")}>
              <Trans>Show all time</Trans>
            </Button>
          ) : (
            <p className="text-neutral-600 dark:text-neutral-400">
              <Trans>Add an expense to see how much you’ve spent.</Trans>
            </p>
          )}
        </div>
      ) : leaderboard.length > 0 ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
            <h2 className="text-xl font-semibold">
              <Trans>Who paid</Trans>
            </h2>
            <span className="text-sm text-neutral-600 dark:text-neutral-400">
              <Plural value={leaderboard.length} one="# participant" other="# participants" />
            </span>
          </div>
          <ol
            className={cn(
              "surface grid grid-cols-1 rounded-3xl",
              showPodium && "gap-x-1.5 px-3 pt-8",
              showPodium && (leaderboard.length === 2 ? "grid-cols-2" : "grid-cols-3"),
            )}
          >
            {leaderboard.map((participant, index) => (
              <StatsParticipantRow
                key={participant.participantId}
                avatarId={party.participants[participant.participantId]?.avatarId}
                rank={showPodium ? index + 1 : undefined}
                currency={party.currency}
                participant={participant}
                option={duplicateNumbers.get(participant.participantId)}
                totalSpent={stats.totalSpent}
                compactAmount={
                  index < 3 ? compactFormatter?.format(participant.totalSpent / 100) : undefined
                }
              />
            ))}
          </ol>
          <p className="px-1 text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>Amounts paid for expenses. Transfers are excluded.</Trans>
          </p>
        </section>
      ) : null}
    </div>
  );
}

const BANNER_TWINKLES = [
  { className: "top-1.5 right-1.5 size-2.5", delay: 0 },
  { className: "bottom-2 left-1.5 size-2", delay: 1.1 },
];

function SparkleGlyph() {
  return (
    <svg viewBox="0 0 10 10" className="size-full" aria-hidden="true">
      <path d="M5 0 6.2 3.8 10 5 6.2 6.2 5 10 3.8 6.2 0 5 3.8 3.8Z" fill="currentColor" />
    </svg>
  );
}

function WrappedBanner({ partyId, symbol }: { partyId: string; symbol?: string }) {
  const year = LATEST_WRAPPED_YEAR;
  const reduceMotion = useReducedMotion();

  return (
    <LazyMotion features={domAnimation}>
      <CardLink
        href={{ to: "/party/$partyId/wrapped/$year", params: { partyId, year: String(year) } }}
        className="items-center gap-4 p-3 pr-4"
      >
        <span
          aria-hidden="true"
          className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-neutral-950 text-2xl dark:bg-neutral-800"
        >
          <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.28),transparent_60%)]" />
          <span className="relative">{symbol || DEFAULT_PARTY_SYMBOL}</span>
          {BANNER_TWINKLES.map((twinkle) => (
            <motion.span
              key={twinkle.className}
              className={cn("absolute text-white", twinkle.className)}
              initial={false}
              animate={
                reduceMotion ? { opacity: 0.7 } : { opacity: [0, 1, 0], scale: [0.4, 1, 0.4] }
              }
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 1.6, repeat: Infinity, repeatDelay: 2.4, delay: twinkle.delay }
              }
            >
              <SparkleGlyph />
            </motion.span>
          ))}
        </span>

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-base leading-tight font-semibold">
            <motion.span
              className="inline-flex"
              initial={false}
              animate={
                reduceMotion ? { rotate: 0 } : { rotate: [0, -14, 10, 0], scale: [1, 1.15, 1] }
              }
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.9, ease: "easeInOut", repeat: Infinity, repeatDelay: 3.2 }
              }
            >
              <Icon
                icon="lucide.sparkles"
                width={16}
                height={16}
                className="text-accent-500 dark:text-accent-400"
              />
            </motion.span>
            <Trans comment="Banner on the stats screen opening the year-in-review story">
              {year} Wrapped
            </Trans>
          </span>
          <span className="truncate text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>Replay your year: biggest bills, partners in crime, and more</Trans>
          </span>
        </span>

        <Icon
          icon="lucide.chevron-right"
          width={20}
          height={20}
          className="shrink-0 text-neutral-400 dark:text-neutral-500"
        />
      </CardLink>
    </LazyMotion>
  );
}

const podiumSteps = [
  "h-20 from-yellow-200 to-amber-400 text-amber-950",
  "h-14 from-slate-100 to-slate-400 text-slate-900",
  "h-10 from-orange-200 to-orange-500 text-orange-950",
];

function WinnerCrown() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 22"
      className="absolute -top-5 left-1/2 w-7 -translate-x-1/2 fill-amber-400"
    >
      <path d="M2 5.5 10 11 16 2l6 9 8-5.5-3 12a42 42 0 0 0-22 0Z" />
      <path
        d="M6 20q10-2.7 20 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="text-amber-500"
      />
      <circle cx="2" cy="5.5" r="2" />
      <circle cx="16" cy="2" r="2" />
      <circle cx="30" cy="5.5" r="2" />
    </svg>
  );
}

function StatsParticipantRow({
  avatarId,
  currency,
  participant,
  option,
  totalSpent,
  rank,
  compactAmount,
}: StatsParticipantRowProps) {
  const ratio = totalSpent > 0 ? participant.totalSpent / totalSpent : 0;
  const label = option ? `${participant.name} · ${t`Option ${option}`}` : participant.name;
  const avatar = <Avatar name={participant.name} className="size-10" />;

  const portrait = avatarId ? (
    <Suspense fallback={avatar}>
      <StatsParticipantAvatarImage
        avatarId={avatarId}
        name={participant.name}
        className="size-10"
      />
    </Suspense>
  ) : (
    avatar
  );

  const archived = participant.isArchived && (
    <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
      <Trans>Archived</Trans>
    </span>
  );

  if (rank && rank <= 3) {
    return (
      <li
        className={cn(
          "relative row-start-1 @container flex min-w-0 flex-col items-center justify-end gap-1 pb-3 text-center",
          rank === 1 && "col-start-2",
          rank === 2 && "col-start-1 pt-6",
          rank === 3 && "col-start-3 pt-10",
        )}
      >
        <span className="sr-only">#{rank}</span>
        <div className="relative mb-1">
          <div aria-hidden="true">{portrait}</div>
          {rank === 1 && <WinnerCrown />}
        </div>
        <div className="flex max-w-full flex-1 flex-col items-center">
          <span className="max-w-full text-sm font-semibold wrap-anywhere">{label}</span>
          {archived}
        </div>
        {compactAmount ? (
          <PopoverTrigger>
            <RowButton
              className="-my-2.5 min-h-11 w-full rounded-xl text-center text-sm font-semibold tracking-tight underline decoration-dotted underline-offset-4"
              aria-label={`${label} · ${formatCurrencyAmount(participant.totalSpent, currency, "$0.00")}`}
            >
              {compactAmount}
            </RowButton>
            <Popover placement="top">
              <PopoverDialog aria-label={label} className="px-4 py-3 font-semibold tabular-nums">
                <CurrencyText amount={participant.totalSpent} currency={currency} />
              </PopoverDialog>
            </Popover>
          </PopoverTrigger>
        ) : (
          <CurrencyText
            amount={participant.totalSpent}
            currency={currency}
            className="max-w-full text-center text-[clamp(0.75rem,14cqi,0.875rem)] font-semibold tracking-tight wrap-anywhere"
          />
        )}
        <span className="text-xs text-neutral-600 dark:text-neutral-400">
          {formatPercent(ratio)}
        </span>
        <div
          aria-hidden="true"
          className={cn(
            "mt-1 w-full rounded-t-2xl rounded-b-md bg-linear-to-b pt-1.5 text-xl font-extrabold",
            podiumSteps[rank - 1],
          )}
        >
          {rank}
        </div>
      </li>
    );
  }

  return (
    <li
      className={cn(
        "relative col-span-full flex items-center gap-3 px-4 py-3 [&:not(:first-child)]:border-t border-neutral-950/5 dark:border-white/10",
        rank && "-mx-3",
      )}
    >
      {rank && <span className="sr-only">#{rank}</span>}
      <div aria-hidden="true" className="relative shrink-0">
        {portrait}
        {rank && (
          <span className="absolute -right-1 -bottom-1 grid h-5 min-w-5 place-items-center rounded-full bg-neutral-100 px-1 text-xs font-bold dark:bg-neutral-700">
            {rank}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-semibold">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="wrap-anywhere">{label}</span>
            {archived}
          </div>
          <CurrencyText
            amount={participant.totalSpent}
            currency={currency}
            className="ml-auto wrap-anywhere tabular-nums"
          />
        </div>
        <div className="mt-1 flex items-center gap-3">
          <div
            aria-hidden="true"
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
          >
            <div
              className="bg-accent-500 dark:bg-accent-400 h-full rounded-full"
              style={{ width: `${ratio * 100}%` }}
            />
          </div>
          <span className="w-10 text-right text-sm text-neutral-600 tabular-nums dark:text-neutral-400">
            {formatPercent(ratio)}
          </span>
        </div>
      </div>
    </li>
  );
}

function StatsParticipantAvatarImage({
  avatarId,
  name,
  className,
}: {
  avatarId: NonNullable<PartyParticipant["avatarId"]>;
  name: string;
  className?: string;
}) {
  const { url } = useMediaFile(avatarId);

  return <Avatar className={className} name={name} url={url} />;
}

function CompactRangePicker({ value, onChange }: CompactRangePickerProps) {
  const { i18n } = useLingui();
  const timezone = getLocalTimeZone();
  const [isOpen, setOpen] = useState(false);

  return (
    <PopoverTrigger isOpen={isOpen} onOpenChange={setOpen}>
      <Button color="input-like" size="md" className="gap-2 font-medium">
        <Icon
          icon="lucide.calendar"
          className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
        />
        <span className="whitespace-normal">
          {formatRangeLabel(value.start.toDate(timezone), value.end.toDate(timezone), i18n.locale)}
        </span>
      </Button>

      <Popover className="w-auto p-2" placement="bottom end">
        <PopoverDialog aria-label={t`Custom range`} className="p-2">
          <RangeCalendar
            aria-label={t({
              comment: "Label for the custom range calendar popover on the party stats screen",
              message: "Custom range",
            })}
            value={value}
            onChange={(nextRange) => {
              if (!nextRange.start || !nextRange.end) {
                return;
              }

              setOpen(false);
              onChange({
                start: nextRange.start,
                end: nextRange.end,
              });
            }}
          >
            <CalendarHeading />
            <CalendarGrid className="max-[360px]:border-spacing-x-0">
              <CalendarGridHeader>
                {(day) => <CalendarHeaderCell>{day}</CalendarHeaderCell>}
              </CalendarGridHeader>
              <CalendarGridBody>{(date) => <CalendarCell date={date} />}</CalendarGridBody>
            </CalendarGrid>
          </RangeCalendar>
        </PopoverDialog>
      </Popover>
    </PopoverTrigger>
  );
}

function getStatsTimeframe(
  timeframeKey: PartyStatsTimeframeKey,
  customRange: StatsCustomRange,
  timezone: string,
): PartyStatsTimeframe {
  switch (timeframeKey) {
    case "all-time":
    case "current-month":
    case "current-year":
      return timeframeKey;
    case "custom-range":
      return {
        type: "custom-range",
        start: customRange.start.toDate(timezone),
        end: customRange.end.toDate(timezone),
      };
    default:
      return {
        type: "calendar-year",
        year: Number.parseInt(timeframeKey.replace("year:", ""), 10),
      };
  }
}

function getDefaultCustomRange({
  locale,
  timezone,
}: {
  locale: string;
  timezone: string;
}): StatsCustomRange {
  const currentDay = today(timezone);

  return {
    start: startOfWeek(currentDay, locale),
    end: endOfWeek(currentDay, locale),
  };
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatRangeLabel(start: Date, end: Date, locale: string) {
  const formatter = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    formatter.formatRange?.(start, end) ?? `${formatter.format(start)} – ${formatter.format(end)}`
  );
}
