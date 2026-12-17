import { decodeTime, isValid } from "ulidx";
import {
  decodeExpenseId,
  exportIntoInput,
  getExpenseTotalAmount,
  getExpenseUnitShares,
  type Expense,
} from "#src/models/expense.ts";
import type { PartyParticipant } from "#src/models/party.ts";

/** The year every Wrapped surface replays unless a caller asks for another one. */
export const PARTY_WRAPPED_YEAR = 2026;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Monday first, matching how most of the app's locales start the week. */
export type PartyWrappedWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type PartyWrappedChronotype = "night-owl" | "early-bird" | "balanced";

export type PartyWrappedChronotypeSource = "you" | "group" | "none";

type ParticipantId = PartyParticipant["id"];

export interface PartyWrappedPerson {
  participantId: ParticipantId;
  name: string;
}

export interface PartyWrappedPayer extends PartyWrappedPerson {
  amount: number;
}

export interface PartyWrappedExpenseHighlight {
  expenseId: Expense["id"];
  name: string;
  paidAt: Date;
  /** Everything paid for the expense, by everyone. */
  totalAmount: number;
  /** What the expense cost you: your part of the split. */
  shareAmount: number;
  /** What you fronted for the expense. */
  paidAmount: number;
  payers: PartyWrappedPayer[];
}

export interface PartyWrappedAmounts {
  involvedExpenseCount: number;
  highestExpense: PartyWrappedExpenseHighlight | null;
  /** Null when there are fewer than two expenses to compare. */
  lowestExpense: PartyWrappedExpenseHighlight | null;
}

export interface PartyWrappedMonth {
  /** 0 for January through 11 for December. */
  month: number;
  paid: number;
  owed: number;
  share: number;
  expenseCount: number;
}

export interface PartyWrappedMonths {
  months: PartyWrappedMonth[];
  peakPaidMonth: PartyWrappedMonth | null;
  peakOwedMonth: PartyWrappedMonth | null;
}

export interface PartyWrappedPartner extends PartyWrappedPerson {
  sharedExpenseCount: number;
  sharedTotalAmount: number;
  /** 0–100: how many of your expenses this person was also part of. */
  percentOfYourExpenses: number;
}

export interface PartyWrappedPayerRank extends PartyWrappedPerson {
  timesPaid: number;
  totalPaid: number;
}

export interface PartyWrappedWeekdayActivity {
  weekday: PartyWrappedWeekday;
  count: number;
  totalAmount: number;
}

export interface PartyWrappedWeekdays {
  days: PartyWrappedWeekdayActivity[];
  peakDay: PartyWrappedWeekdayActivity | null;
  maxCount: number;
  yourDays: PartyWrappedWeekdayActivity[];
  yourPeakDay: PartyWrappedWeekdayActivity | null;
}

export interface PartyWrappedLoggedExpense {
  expenseId: Expense["id"];
  name: string;
  createdAt: Date;
}

export interface PartyWrappedChronotypeBuckets {
  /** 05:00–11:59 */
  earlyBird: number;
  /** 12:00–17:59 */
  afternoon: number;
  /** 18:00–21:59 */
  evening: number;
  /** 22:00–04:59 */
  nightOwl: number;
}

export interface PartyWrappedChronotypeResult {
  persona: PartyWrappedChronotype;
  source: PartyWrappedChronotypeSource;
  sampleCount: number;
  /** Logged expenses per local hour, 0 through 23. */
  hourCounts: number[];
  buckets: PartyWrappedChronotypeBuckets;
  /** 0–100: evening and night logging (18:00–04:59). */
  nightOwlPercent: number;
  /** 0–100: morning logging (05:00–11:59). */
  earlyBirdPercent: number;
  peakHour: number | null;
  /** Logged closest to the end of the night (04:59). */
  latestExpense: PartyWrappedLoggedExpense | null;
  /** Logged closest to the start of the morning (05:00). */
  earliestExpense: PartyWrappedLoggedExpense | null;
}

export interface PartyWrappedBalanceTime extends PartyWrappedPerson {
  positiveMs: number;
  negativeMs: number;
  evenMs: number;
  positiveDays: number;
  negativeDays: number;
  /** 0–100 of the elapsed window. */
  positivePercent: number;
  /** 0–100 of the elapsed window. */
  negativePercent: number;
  startingBalance: number;
  endingBalance: number;
  peakPositiveBalance: number;
  deepestNegativeBalance: number;
  /** How many non-transfer expenses in the year flipped this participant's balance across zero. */
  flipCount: number;
}

export interface PartyWrappedBalanceTimeline {
  windowStart: Date;
  windowEnd: Date;
  windowMs: number;
  windowDays: number;
  participants: PartyWrappedBalanceTime[];
  mostTimePositive: PartyWrappedBalanceTime | null;
  mostTimeNegative: PartyWrappedBalanceTime | null;
  /** The viewer's own balance-time stats for the year, if they are in the party. */
  currentParticipant: PartyWrappedBalanceTime | null;
  /** Total positive balance currently riding on the group's open tab at `windowEnd`. */
  openTabAmount: number;
  /** Non-transfer expenses in the year that flipped at least one participant across zero. */
  balanceFlipCount: number;
  /** Participants with at least one balance flip, ranked from most flips to fewest. */
  flipRanking: PartyWrappedBalanceTime[];
  /** Participant with the deepest negative ending balance (up next to pick up the tab). */
  nextPayer: PartyWrappedBalanceTime | null;
  /** Participant with the highest positive ending balance (currently owed the most). */
  topCreditor: PartyWrappedBalanceTime | null;
}

export interface PartyWrappedSettlement {
  expenseId: Expense["id"];
  fromId: ParticipantId;
  fromName: string;
  toId: ParticipantId;
  toName: string;
  amount: number;
  paidAt: Date;
}

export interface PartyWrappedSettler extends PartyWrappedPerson {
  count: number;
  totalAmount: number;
}

export interface PartyWrappedSettlements {
  count: number;
  totalAmount: number;
  biggestSettlement: PartyWrappedSettlement | null;
  topSettler: PartyWrappedSettler | null;
  /** Settlements you paid or received (excluding cross-group debt transfers). */
  userSettledCount: number;
  userSettledAmount: number;
  userPaidCount: number;
  userReceivedCount: number;
  /** Cross-group debt transfers moved out of or brought into this party. */
  crossGroupCount: number;
  crossGroupTotalAmount: number;
  crossGroupOutCount: number;
  crossGroupOutAmount: number;
  crossGroupInCount: number;
  crossGroupInAmount: number;
  /** Largest single cross-group debt transfer, normalized so `from` is debtor and `to` is creditor. */
  biggestCrossGroup: PartyWrappedSettlement | null;
}

export interface PartyWrappedGroupMonthParticipant extends PartyWrappedPerson {
  expenseCount: number;
  totalPaid: number;
  totalShare: number;
}

export interface PartyWrappedGroupMonth {
  /** Zero-based month index, 0 = January. */
  month: number;
  expenseCount: number;
  totalAmount: number;
  /** Participants active during this month, ranked by total share then bills joined. */
  topParticipants: PartyWrappedGroupMonthParticipant[];
}

export interface PartyWrappedGroupMonths {
  months: PartyWrappedGroupMonth[];
  peakActivityMonth: PartyWrappedGroupMonth | null;
}

export interface PartyWrappedCalendarMonth {
  /** Zero-based month index, 0 = January. */
  month: number;
  /** Number of calendar days in this month (28–31). */
  daysInMonth: number;
  /** Monday-first weekday index of day 1 (0 = Monday, 6 = Sunday). */
  firstWeekday: PartyWrappedWeekday;
  /** Map of 1-based day-of-month to number of non-transfer group expenses logged that day. */
  activeDays: Record<number, number>;
  /** Total non-transfer group expenses logged during this month. */
  expenseCount: number;
}

export interface PartyWrappedCalendar {
  months: PartyWrappedCalendarMonth[];
  /** Number of distinct calendar days with at least one non-transfer group expense. */
  activeDayCount: number;
  /** Number of distinct months with at least one non-transfer group expense. */
  activeMonthCount: number;
  /** Total non-transfer group expenses logged during the year. */
  totalExpenseCount: number;
  /** Highest number of expenses logged on a single calendar day. */
  maxDayExpenseCount: number;
}

export interface PartyWrappedPodiumEntry extends PartyWrappedPerson {
  rank: number;
  expenseCount: number;
  timesPaid: number;
  totalPaid: number;
}

export interface PartyWrappedPodium {
  entries: PartyWrappedPodiumEntry[];
  totalParticipants: number;
  currentParticipant: PartyWrappedPodiumEntry | null;
}

export interface PartyWrappedSummary {
  totalSpent: number;
  expenseCount: number;
  transferCount: number;
  activeParticipantCount: number;
  yourExpenseCount: number;
  yourShareTotal: number;
  yourPaidTotal: number;
  firstExpenseAt: Date | null;
  lastExpenseAt: Date | null;
}

/**
 * Expense names for the ticker-tape bands behind some slides: recurring names first, then
 * the biggest single bills. Each contextual list leads with names from that slide's story
 * and pads with `notable`, or is `notable` itself when the story has fewer than three names.
 */
export interface PartyWrappedTickerExpenses {
  /** Group-wide, from every non-transfer expense of the year. */
  notable: string[];
  /** Expenses paid on the peak weekday. */
  weekdays: string[];
  /** Your expenses in the month you paid the most. */
  months: string[];
  /** Your expenses in the month you owed the most. */
  monthsOwed: string[];
  /** Group expenses in the group's busiest month. */
  groupMonths: string[];
  /** Your expenses shared with your top partner. */
  partners: string[];
  /** Expenses fronted by the group's top payer. */
  banker: string[];
}

export interface PartyWrappedCountdown {
  /** True only while `now` falls inside `year` (`yearStart <= now < yearEnd`). */
  isYearInProgress: boolean;
  /** Local timestamp (ms) when `year` closes (`Jan 1 00:00:00` of `year + 1`). */
  yearEndsAtMs: number;
  /** Snapshot timestamp (ms) used to build this Wrapped result. */
  capturedAtMs: number;
  /** 1-based local day of the year (`1..365`, or `1..366` in a leap year). */
  dayOfYear: number;
  /** Total calendar days in `year` (365 or 366). */
  totalDaysInYear: number;
  /** 0–100 integer share of the year elapsed at `capturedAtMs`. */
  yearElapsedPercent: number;
}

export interface PartyWrappedCountdownParts {
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isComplete: boolean;
}

/** Splits the remaining time until `yearEndsAtMs` into whole days, hours, minutes, and seconds. */
export function getWrappedCountdownParts(
  yearEndsAtMs: number,
  nowMs: number,
): PartyWrappedCountdownParts {
  const remainingMs = Math.max(0, yearEndsAtMs - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    remainingMs,
    days,
    hours,
    minutes,
    seconds,
    isComplete: remainingMs <= 0,
  };
}

export interface PartyWrappedResult {
  year: number;
  currentParticipant: PartyWrappedPerson;
  hasActivity: boolean;
  countdown: PartyWrappedCountdown;
  summary: PartyWrappedSummary;
  amounts: PartyWrappedAmounts;
  months: PartyWrappedMonths;
  groupMonths: PartyWrappedGroupMonths;
  calendar: PartyWrappedCalendar;
  partners: PartyWrappedPartner[];
  payers: PartyWrappedPayerRank[];
  weekdays: PartyWrappedWeekdays;
  chronotype: PartyWrappedChronotypeResult;
  balanceTimeline: PartyWrappedBalanceTimeline;
  settlements: PartyWrappedSettlements;
  podium: PartyWrappedPodium;
  tickerExpenses: PartyWrappedTickerExpenses;
}

export interface CalculatePartyWrappedOptions {
  expenses: Expense[];
  participants: Record<ParticipantId, PartyParticipant>;
  currentParticipantId: ParticipantId;
  year?: number;
  now?: Date;
}

interface InvolvedExpense {
  expense: Expense;
  total: number;
  unitShares: Record<ParticipantId, number>;
}

/**
 * Builds the per-group year in review. Pure: every input arrives through options, so the
 * result only changes when the expenses, the participants, or the clock change.
 */
export function calculatePartyWrapped({
  expenses,
  participants,
  currentParticipantId,
  year = PARTY_WRAPPED_YEAR,
  now = new Date(),
}: CalculatePartyWrappedOptions): PartyWrappedResult {
  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year + 1, 0, 1);

  const getName = (participantId: ParticipantId) =>
    participants[participantId]?.name ?? participantId;

  const yearExpenses = expenses.filter((expense) => isWithin(expense.paidAt, yearStart, yearEnd));
  const groupExpenses: InvolvedExpense[] = [];
  const transfers: Expense[] = [];

  for (const expense of yearExpenses) {
    if (expense.isTransfer) {
      transfers.push(expense);
      continue;
    }

    groupExpenses.push({
      expense,
      total: getExpenseTotalAmount(expense),
      unitShares: getExpenseUnitShares(expense),
    });
  }

  const yourExpenses = groupExpenses.filter((entry) =>
    isParticipantInvolved(entry, currentParticipantId),
  );

  const summary = calculateSummary({
    groupExpenses,
    yourExpenses,
    transferCount: transfers.length,
    currentParticipantId,
  });

  const months = calculateMonths(yourExpenses, currentParticipantId);
  const groupMonths = calculateGroupMonths(groupExpenses, getName);
  const calendar = calculateYearCalendar(groupExpenses, year);
  const partners = calculatePartners(yourExpenses, currentParticipantId, getName);
  const payers = calculatePayers(groupExpenses, getName);
  const weekdays = calculateWeekdays(groupExpenses, yourExpenses);
  const podium = calculatePodium(groupExpenses, currentParticipantId, getName);
  const countdown = calculateCountdown(year, yearStart, yearEnd, now);

  return {
    year,
    currentParticipant: {
      participantId: currentParticipantId,
      name: getName(currentParticipantId),
    },
    hasActivity: groupExpenses.length > 0 || transfers.length > 0,
    countdown,
    summary,
    amounts: calculateAmounts(yourExpenses, currentParticipantId, getName),
    months,
    groupMonths,
    calendar,
    partners,
    payers,
    weekdays,
    chronotype: calculateChronotype(
      yourExpenses.length > 0 ? yourExpenses : groupExpenses,
      yourExpenses.length > 0 ? "you" : "group",
    ),
    balanceTimeline: calculateBalanceTimeline({
      expenses,
      participants,
      currentParticipantId,
      yearStart,
      yearEnd,
      now,
    }),
    settlements: calculateSettlements(transfers, currentParticipantId, getName),
    podium,
    tickerExpenses: calculateTickerExpenses({
      groupExpenses,
      yourExpenses,
      currentParticipantId,
      months,
      groupMonths,
      partners,
      payers,
      weekdays,
    }),
  };
}

/** How many names a ticker band cycles through. */
export const WRAPPED_TICKER_NAME_LIMIT = 8;

/** Longer names are cut with an ellipsis so one bill never fills a whole band. */
export const WRAPPED_TICKER_NAME_MAX_LENGTH = 28;

/** A slide's own names replace the group-wide list only when there are at least this many. */
const TICKER_CONTEXT_MIN = 3;

function normalizeExpenseName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

function truncateTickerName(name: string) {
  // Array.from keeps emoji and other surrogate pairs whole.
  const characters = Array.from(name);

  if (characters.length <= WRAPPED_TICKER_NAME_MAX_LENGTH) return name;

  const cut = characters.slice(0, WRAPPED_TICKER_NAME_MAX_LENGTH - 1).join("");
  const lastSpace = cut.lastIndexOf(" ");
  // Prefer ending on a whole word, unless that would drop most of the name.
  const kept = lastSpace >= WRAPPED_TICKER_NAME_MAX_LENGTH / 2 ? cut.slice(0, lastSpace) : cut;

  return `${kept.trimEnd()}…`;
}

interface ExpenseNameGroup {
  count: number;
  total: number;
  max: number;
  /** Each spelling of the name and how often it was used, in first-seen order. */
  spellings: Map<string, number>;
}

function getDisplaySpelling(spellings: Map<string, number>) {
  let display = "";
  let displayCount = 0;

  for (const [spelling, count] of spellings) {
    if (count > displayCount) {
      display = spelling;
      displayCount = count;
    }
  }

  return display;
}

/**
 * The names worth printing on a ticker: names used two or more times first (most used, then
 * most spent), then the biggest single bills. Names match case-insensitively and keep their
 * most common spelling. Transfers and blank names are skipped.
 */
export function pickNotableExpenseNames(
  expenses: readonly Expense[],
  limit = WRAPPED_TICKER_NAME_LIMIT,
): string[] {
  const groups = new Map<string, ExpenseNameGroup>();

  for (const expense of expenses) {
    if (expense.isTransfer) continue;

    const name = normalizeExpenseName(expense.name);

    if (!name) continue;

    const key = name.toLocaleLowerCase();
    const amount = getExpenseTotalAmount(expense);

    const group = groups.get(key) ?? {
      count: 0,
      total: 0,
      max: 0,
      spellings: new Map<string, number>(),
    };

    group.count += 1;
    group.total += amount;
    group.max = Math.max(group.max, amount);
    group.spellings.set(name, (group.spellings.get(name) ?? 0) + 1);
    groups.set(key, group);
  }

  const ranked = Array.from(groups.values(), (group) => ({
    ...group,
    name: getDisplaySpelling(group.spellings),
    recurrent: group.count >= 2,
  }));

  ranked.sort((left, right) => {
    if (left.recurrent !== right.recurrent) return left.recurrent ? -1 : 1;

    const byRecurrence = left.recurrent ? right.count - left.count || right.total - left.total : 0;

    return byRecurrence || right.max - left.max || left.name.localeCompare(right.name);
  });

  return ranked.slice(0, limit).map((group) => truncateTickerName(group.name));
}

/** A slide's own names first, padded with the group-wide names up to the limit. */
function withTickerContext(slice: Expense[], notable: string[]) {
  const contextual = pickNotableExpenseNames(slice);

  if (contextual.length < TICKER_CONTEXT_MIN) return notable;

  const seen = new Set(contextual.map((name) => name.toLocaleLowerCase()));
  const padded = [...contextual];

  for (const name of notable) {
    if (padded.length >= WRAPPED_TICKER_NAME_LIMIT) break;

    const key = name.toLocaleLowerCase();

    if (seen.has(key)) continue;

    seen.add(key);
    padded.push(name);
  }

  return padded;
}

const DECORATIVE_EXPENSE_SLIDE_COUNT = 4;

/**
 * Reserves up to `targetCount` expense names for one decorative slide without repeating titles
 * already claimed by earlier slides. Falls back to reusing names only when a party has too few
 * distinct expense titles to fill `minCount`.
 */
function reserveSlideExpenseNames({
  preferred,
  secondary = [],
  allGroupNames,
  usedKeys,
  targetCount,
}: {
  preferred: Expense[];
  secondary?: Expense[];
  allGroupNames: readonly string[];
  usedKeys: Set<string>;
  targetCount: number;
}): string[] {
  if (allGroupNames.length === 0) return [];

  const picked: string[] = [];
  const slideSeen = new Set<string>();

  const takeUnused = (candidates: readonly string[]) => {
    for (const name of candidates) {
      if (picked.length >= targetCount) break;

      const key = name.toLocaleLowerCase();

      if (usedKeys.has(key) || slideSeen.has(key)) continue;

      slideSeen.add(key);
      usedKeys.add(key);
      picked.push(name);
    }
  };

  const preferredNames = pickNotableExpenseNames(preferred, Number.POSITIVE_INFINITY);

  const secondaryNames =
    secondary.length > 0 ? pickNotableExpenseNames(secondary, Number.POSITIVE_INFINITY) : [];

  takeUnused(preferredNames);
  takeUnused(secondaryNames);
  takeUnused(allGroupNames);

  // Small-party fallback: only repeat titles already used on another slide when the party has
  // too few unique expense names to reach `minCount`.
  const minCount = Math.min(TICKER_CONTEXT_MIN, allGroupNames.length);

  if (picked.length < minCount) {
    for (const pool of [preferredNames, secondaryNames, allGroupNames]) {
      for (const name of pool) {
        if (picked.length >= minCount) break;

        const key = name.toLocaleLowerCase();

        if (slideSeen.has(key)) continue;

        slideSeen.add(key);
        picked.push(name);
      }
    }
  }

  return picked;
}

function calculateTickerExpenses({
  groupExpenses,
  yourExpenses,
  currentParticipantId,
  months,
  groupMonths,
  partners,
  payers,
  weekdays,
}: {
  groupExpenses: InvolvedExpense[];
  yourExpenses: InvolvedExpense[];
  currentParticipantId: ParticipantId;
  months: PartyWrappedMonths;
  groupMonths: PartyWrappedGroupMonths;
  partners: PartyWrappedPartner[];
  payers: PartyWrappedPayerRank[];
  weekdays: PartyWrappedWeekdays;
}): PartyWrappedTickerExpenses {
  const allGroupNames = pickNotableExpenseNames(
    groupExpenses.map((entry) => entry.expense),
    Number.POSITIVE_INFINITY,
  );

  const notable = allGroupNames.slice(0, WRAPPED_TICKER_NAME_LIMIT);
  const usedKeys = new Set<string>();

  // Divide the available unique titles fairly across the 4 decorative slides so medium-sized
  // parties still avoid repeating any title across the entire Wrapped experience.
  const perSlideTarget = Math.min(
    WRAPPED_TICKER_NAME_LIMIT,
    Math.max(TICKER_CONTEXT_MIN, Math.floor(allGroupNames.length / DECORATIVE_EXPENSE_SLIDE_COUNT)),
  );

  const filterExpenses = (entries: InvolvedExpense[], keep: (entry: InvolvedExpense) => boolean) =>
    entries.flatMap((entry) => (keep(entry) ? [entry.expense] : []));

  const slice = (entries: InvolvedExpense[], keep: (entry: InvolvedExpense) => boolean) =>
    withTickerContext(filterExpenses(entries, keep), notable);

  const peakDay = weekdays.peakDay;
  const peakPaidMonth = months.peakPaidMonth;
  const peakOwedMonth = months.peakOwedMonth;
  const peakGroupMonth = groupMonths.peakActivityMonth;
  const topPartner = partners.at(0);
  const topPayer = payers.at(0);

  // Reserve in story order: 03 Paid Most -> 04 Owed Most -> 05 Group Month -> 09 Weekdays.
  const monthsPaidNames = reserveSlideExpenseNames({
    preferred: peakPaidMonth
      ? filterExpenses(
          yourExpenses,
          (entry) =>
            entry.expense.paidAt.getMonth() === peakPaidMonth.month &&
            (entry.expense.paidBy[currentParticipantId] ?? 0) > 0,
        )
      : [],
    secondary: peakPaidMonth
      ? filterExpenses(
          yourExpenses,
          (entry) => entry.expense.paidAt.getMonth() === peakPaidMonth.month,
        )
      : [],
    allGroupNames,
    usedKeys,
    targetCount: perSlideTarget,
  });

  const monthsOwedNames = reserveSlideExpenseNames({
    preferred: peakOwedMonth
      ? filterExpenses(
          yourExpenses,
          (entry) =>
            entry.expense.paidAt.getMonth() === peakOwedMonth.month &&
            (entry.unitShares[currentParticipantId] ?? 0) >
              (entry.expense.paidBy[currentParticipantId] ?? 0),
        )
      : [],
    secondary: peakOwedMonth
      ? filterExpenses(
          yourExpenses,
          (entry) => entry.expense.paidAt.getMonth() === peakOwedMonth.month,
        )
      : [],
    allGroupNames,
    usedKeys,
    targetCount: perSlideTarget,
  });

  const groupMonthsNames = reserveSlideExpenseNames({
    preferred: peakGroupMonth
      ? filterExpenses(
          groupExpenses,
          (entry) => entry.expense.paidAt.getMonth() === peakGroupMonth.month,
        )
      : [],
    allGroupNames,
    usedKeys,
    targetCount: perSlideTarget,
  });

  const weekdaysNames = reserveSlideExpenseNames({
    preferred: peakDay
      ? filterExpenses(
          groupExpenses,
          (entry) => getWrappedWeekday(entry.expense.paidAt) === peakDay.weekday,
        )
      : [],
    allGroupNames,
    usedKeys,
    targetCount: perSlideTarget,
  });

  return {
    notable,
    weekdays: weekdaysNames,
    months: monthsPaidNames,
    monthsOwed: monthsOwedNames,
    groupMonths: groupMonthsNames,
    partners: topPartner
      ? slice(yourExpenses, (entry) => isParticipantInvolved(entry, topPartner.participantId))
      : notable,
    banker: topPayer
      ? slice(groupExpenses, (entry) => (entry.expense.paidBy[topPayer.participantId] ?? 0) > 0)
      : notable,
  };
}

/**
 * When the expense was logged, read from the ULID that prefixes its ID. Null for IDs that
 * do not start with a valid ULID, such as hand-written fixtures or foreign imports.
 */
export function getExpenseCreatedAtFromId(expenseId: string): Date | null {
  const { expenseId: ulidPart } = decodeExpenseId(expenseId);

  if (!ulidPart || !isValid(ulidPart)) {
    return null;
  }

  try {
    const time = decodeTime(ulidPart);

    return Number.isFinite(time) ? new Date(time) : null;
  } catch {
    return null;
  }
}

/** Monday is 0 and Sunday is 6. */
export function getWrappedWeekday(date: Date): PartyWrappedWeekday {
  // SAFETY: (getDay() + 6) % 7 is always an integer from 0 to 6.
  return ((date.getDay() + 6) % 7) as PartyWrappedWeekday;
}

/**
 * How one expense moves each participant's balance, computed the same way as
 * `calculateBalancesByParticipant`: from the payer-by-payer inputs, counting only party
 * participants.
 */
export function getExpenseBalanceDeltas(
  expense: Expense,
  participantIds: ReadonlySet<ParticipantId>,
): Map<ParticipantId, number> {
  // Amounts are integer minor units, so plain sums stay exact.
  const deltas = new Map<ParticipantId, number>();

  function addDelta(participantId: ParticipantId, amount: number) {
    deltas.set(participantId, (deltas.get(participantId) ?? 0) + amount);
  }

  for (const input of exportIntoInput(expense)) {
    if (!participantIds.has(input.paidBy)) {
      continue;
    }

    for (const [participantId, amount] of Object.entries(input.paidFor)) {
      if (participantId === input.paidBy || !participantIds.has(participantId)) {
        continue;
      }

      addDelta(input.paidBy, amount);
      addDelta(participantId, -amount);
    }
  }

  return deltas;
}

function isWithin(date: Date, start: Date, end: Date) {
  const time = date.getTime();

  return time >= start.getTime() && time < end.getTime();
}

function isParticipantInvolved(entry: InvolvedExpense, participantId: ParticipantId) {
  return (
    (entry.expense.paidBy[participantId] ?? 0) > 0 || (entry.unitShares[participantId] ?? 0) > 0
  );
}

function calculateSummary({
  groupExpenses,
  yourExpenses,
  transferCount,
  currentParticipantId,
}: {
  groupExpenses: InvolvedExpense[];
  yourExpenses: InvolvedExpense[];
  transferCount: number;
  currentParticipantId: ParticipantId;
}): PartyWrappedSummary {
  const activeParticipants = new Set<ParticipantId>();
  let totalSpent = 0;
  let firstExpenseAt: Date | null = null;
  let lastExpenseAt: Date | null = null;

  for (const entry of groupExpenses) {
    totalSpent += entry.total;

    for (const [participantId, amount] of Object.entries(entry.expense.paidBy)) {
      if (amount > 0) activeParticipants.add(participantId);
    }

    for (const [participantId, amount] of Object.entries(entry.unitShares)) {
      if (amount > 0) activeParticipants.add(participantId);
    }

    if (!firstExpenseAt || entry.expense.paidAt < firstExpenseAt) {
      firstExpenseAt = entry.expense.paidAt;
    }

    if (!lastExpenseAt || entry.expense.paidAt > lastExpenseAt) {
      lastExpenseAt = entry.expense.paidAt;
    }
  }

  let yourShareTotal = 0;
  let yourPaidTotal = 0;

  for (const entry of yourExpenses) {
    yourShareTotal += entry.unitShares[currentParticipantId] ?? 0;
    yourPaidTotal += entry.expense.paidBy[currentParticipantId] ?? 0;
  }

  return {
    totalSpent,
    expenseCount: groupExpenses.length,
    transferCount,
    activeParticipantCount: activeParticipants.size,
    yourExpenseCount: yourExpenses.length,
    yourShareTotal,
    yourPaidTotal,
    firstExpenseAt,
    lastExpenseAt,
  };
}

function toHighlight(
  entry: InvolvedExpense,
  participantId: ParticipantId,
  getName: (participantId: ParticipantId) => string,
): PartyWrappedExpenseHighlight {
  const payers = Object.entries(entry.expense.paidBy)
    .filter(([, amount]) => amount > 0)
    .map(([payerId, amount]) => ({ participantId: payerId, name: getName(payerId), amount }));

  payers.sort((left, right) => right.amount - left.amount || left.name.localeCompare(right.name));

  return {
    expenseId: entry.expense.id,
    name: entry.expense.name,
    paidAt: entry.expense.paidAt,
    totalAmount: entry.total,
    shareAmount: entry.unitShares[participantId] ?? 0,
    paidAmount: entry.expense.paidBy[participantId] ?? 0,
    payers,
  };
}

function calculateAmounts(
  yourExpenses: InvolvedExpense[],
  participantId: ParticipantId,
  getName: (participantId: ParticipantId) => string,
): PartyWrappedAmounts {
  const ranked = yourExpenses.filter((entry) => entry.total > 0);

  const compareShare = (left: InvolvedExpense, right: InvolvedExpense) =>
    (right.unitShares[participantId] ?? 0) - (left.unitShares[participantId] ?? 0);

  const compareStable = (left: InvolvedExpense, right: InvolvedExpense) =>
    left.expense.paidAt.getTime() - right.expense.paidAt.getTime() ||
    left.expense.id.localeCompare(right.expense.id);

  ranked.sort(
    (left, right) =>
      right.total - left.total || compareShare(left, right) || compareStable(left, right),
  );

  const highest = ranked.at(0);
  // The same expense cannot be both the biggest and the smallest.
  const lowest = ranked.length > 1 ? ranked.at(-1) : undefined;

  return {
    involvedExpenseCount: yourExpenses.length,
    highestExpense: highest ? toHighlight(highest, participantId, getName) : null,
    lowestExpense: lowest ? toHighlight(lowest, participantId, getName) : null,
  };
}

function calculateMonths(
  yourExpenses: InvolvedExpense[],
  participantId: ParticipantId,
): PartyWrappedMonths {
  const months: PartyWrappedMonth[] = Array.from({ length: 12 }, (_, month) => ({
    month,
    paid: 0,
    owed: 0,
    share: 0,
    expenseCount: 0,
  }));

  for (const entry of yourExpenses) {
    const month = months[entry.expense.paidAt.getMonth()];
    const paid = entry.expense.paidBy[participantId] ?? 0;
    const share = entry.unitShares[participantId] ?? 0;

    month.paid += paid;
    month.share += share;
    month.owed += Math.max(0, share - paid);
    month.expenseCount += 1;
  }

  return {
    months,
    peakPaidMonth: pickPeak(months, (month) => month.paid),
    peakOwedMonth: pickPeak(months, (month) => month.owed),
  };
}

function calculateGroupMonths(
  groupExpenses: InvolvedExpense[],
  getName: (participantId: ParticipantId) => string,
): PartyWrappedGroupMonths {
  const buckets = Array.from({ length: 12 }, (_, month) => ({
    month,
    expenseCount: 0,
    totalAmount: 0,
    participants: new Map<ParticipantId, PartyWrappedGroupMonthParticipant>(),
  }));

  for (const entry of groupExpenses) {
    const bucket = buckets[entry.expense.paidAt.getMonth()];

    bucket.expenseCount += 1;
    bucket.totalAmount += entry.total;

    const involvedIds = new Set<ParticipantId>([
      ...Object.keys(entry.expense.paidBy),
      ...Object.keys(entry.unitShares),
    ]);

    for (const participantId of involvedIds) {
      if (!isParticipantInvolved(entry, participantId)) continue;

      const existing = bucket.participants.get(participantId) ?? {
        participantId,
        name: getName(participantId),
        expenseCount: 0,
        totalPaid: 0,
        totalShare: 0,
      };

      existing.expenseCount += 1;
      existing.totalPaid += entry.expense.paidBy[participantId] ?? 0;
      existing.totalShare += entry.unitShares[participantId] ?? 0;
      bucket.participants.set(participantId, existing);
    }
  }

  const months: PartyWrappedGroupMonth[] = buckets.map((bucket) => {
    const topParticipants = Array.from(bucket.participants.values());

    topParticipants.sort(
      (left, right) =>
        right.totalShare - left.totalShare ||
        right.expenseCount - left.expenseCount ||
        right.totalPaid - left.totalPaid ||
        left.name.localeCompare(right.name),
    );

    return {
      month: bucket.month,
      expenseCount: bucket.expenseCount,
      totalAmount: bucket.totalAmount,
      topParticipants,
    };
  });

  let peakActivityMonth: PartyWrappedGroupMonth | null = null;

  for (const month of months) {
    if (month.expenseCount === 0) continue;

    if (
      !peakActivityMonth ||
      month.expenseCount > peakActivityMonth.expenseCount ||
      (month.expenseCount === peakActivityMonth.expenseCount &&
        month.totalAmount > peakActivityMonth.totalAmount)
    ) {
      peakActivityMonth = month;
    }
  }

  return { months, peakActivityMonth };
}

function calculateYearCalendar(
  groupExpenses: InvolvedExpense[],
  year: number,
): PartyWrappedCalendar {
  const months: PartyWrappedCalendarMonth[] = Array.from({ length: 12 }, (_, month) => ({
    month,
    daysInMonth: new Date(year, month + 1, 0).getDate(),
    firstWeekday: getWrappedWeekday(new Date(year, month, 1)),
    activeDays: {},
    expenseCount: 0,
  }));

  let maxDayExpenseCount = 0;

  for (const entry of groupExpenses) {
    const monthBucket = months[entry.expense.paidAt.getMonth()];
    const day = entry.expense.paidAt.getDate();
    const nextCount = (monthBucket.activeDays[day] ?? 0) + 1;

    monthBucket.activeDays[day] = nextCount;
    monthBucket.expenseCount += 1;

    if (nextCount > maxDayExpenseCount) {
      maxDayExpenseCount = nextCount;
    }
  }

  let activeDayCount = 0;
  let activeMonthCount = 0;

  for (const month of months) {
    const daysWithBills = Object.keys(month.activeDays).length;

    if (daysWithBills > 0) {
      activeDayCount += daysWithBills;
      activeMonthCount += 1;
    }
  }

  return {
    months,
    activeDayCount,
    activeMonthCount,
    totalExpenseCount: groupExpenses.length,
    maxDayExpenseCount,
  };
}

function calculatePodium(
  groupExpenses: InvolvedExpense[],
  currentParticipantId: ParticipantId,
  getName: (participantId: ParticipantId) => string,
): PartyWrappedPodium {
  const stats = new Map<
    ParticipantId,
    {
      participantId: ParticipantId;
      name: string;
      expenseCount: number;
      timesPaid: number;
      totalPaid: number;
    }
  >();

  for (const entry of groupExpenses) {
    const involvedIds = new Set<ParticipantId>([
      ...Object.keys(entry.expense.paidBy),
      ...Object.keys(entry.unitShares),
    ]);

    for (const participantId of involvedIds) {
      if (!isParticipantInvolved(entry, participantId)) continue;

      const paid = entry.expense.paidBy[participantId] ?? 0;

      const existing = stats.get(participantId) ?? {
        participantId,
        name: getName(participantId),
        expenseCount: 0,
        timesPaid: 0,
        totalPaid: 0,
      };

      existing.expenseCount += 1;

      if (paid > 0) {
        existing.timesPaid += 1;
        existing.totalPaid += paid;
      }

      stats.set(participantId, existing);
    }
  }

  const sorted = Array.from(stats.values()).sort(
    (left, right) => right.totalPaid - left.totalPaid || left.name.localeCompare(right.name),
  );

  const entries: PartyWrappedPodiumEntry[] = sorted.map((entry, index) => ({
    ...entry,
    rank: index + 1,
  }));

  return {
    entries,
    totalParticipants: entries.length,
    currentParticipant:
      entries.find((entry) => entry.participantId === currentParticipantId) ?? null,
  };
}

/** The first entry with the highest positive value, or null when every value is zero. */
function pickPeak<T>(entries: T[], getValue: (entry: T) => number): T | null {
  let peak: T | null = null;
  let peakValue = 0;

  for (const entry of entries) {
    const value = getValue(entry);

    if (value > peakValue) {
      peak = entry;
      peakValue = value;
    }
  }

  return peak;
}

function calculatePartners(
  yourExpenses: InvolvedExpense[],
  participantId: ParticipantId,
  getName: (participantId: ParticipantId) => string,
): PartyWrappedPartner[] {
  const partners = new Map<ParticipantId, PartyWrappedPartner>();

  for (const entry of yourExpenses) {
    const others = new Set<ParticipantId>([
      ...Object.keys(entry.expense.paidBy),
      ...Object.keys(entry.unitShares),
    ]);

    for (const otherId of others) {
      if (otherId === participantId || !isParticipantInvolved(entry, otherId)) {
        continue;
      }

      const partner = partners.get(otherId) ?? {
        participantId: otherId,
        name: getName(otherId),
        sharedExpenseCount: 0,
        sharedTotalAmount: 0,
        percentOfYourExpenses: 0,
      };

      partner.sharedExpenseCount += 1;
      partner.sharedTotalAmount += entry.total;
      partners.set(otherId, partner);
    }
  }

  const ranked = Array.from(partners.values());

  for (const partner of ranked) {
    partner.percentOfYourExpenses =
      yourExpenses.length > 0 ? (partner.sharedExpenseCount / yourExpenses.length) * 100 : 0;
  }

  ranked.sort(
    (left, right) =>
      right.sharedExpenseCount - left.sharedExpenseCount ||
      right.sharedTotalAmount - left.sharedTotalAmount ||
      left.name.localeCompare(right.name),
  );

  return ranked;
}

function calculatePayers(
  groupExpenses: InvolvedExpense[],
  getName: (participantId: ParticipantId) => string,
): PartyWrappedPayerRank[] {
  const payers = new Map<ParticipantId, PartyWrappedPayerRank>();

  for (const { expense } of groupExpenses) {
    for (const [participantId, amount] of Object.entries(expense.paidBy)) {
      if (amount <= 0) continue;

      const payer = payers.get(participantId) ?? {
        participantId,
        name: getName(participantId),
        timesPaid: 0,
        totalPaid: 0,
      };

      payer.timesPaid += 1;
      payer.totalPaid += amount;
      payers.set(participantId, payer);
    }
  }

  const ranked = Array.from(payers.values());

  ranked.sort(
    (left, right) =>
      right.timesPaid - left.timesPaid ||
      right.totalPaid - left.totalPaid ||
      left.name.localeCompare(right.name),
  );

  return ranked;
}

function bucketWeekdays(entries: InvolvedExpense[]): PartyWrappedWeekdayActivity[] {
  const days: PartyWrappedWeekdayActivity[] = Array.from({ length: 7 }, (_, weekday) => ({
    // SAFETY: Array.from with length 7 yields indexes 0 through 6.
    weekday: weekday as PartyWrappedWeekday,
    count: 0,
    totalAmount: 0,
  }));

  for (const entry of entries) {
    const day = days[getWrappedWeekday(entry.expense.paidAt)];

    day.count += 1;
    day.totalAmount += entry.total;
  }

  return days;
}

function calculateWeekdays(
  groupExpenses: InvolvedExpense[],
  yourExpenses: InvolvedExpense[],
): PartyWrappedWeekdays {
  const days = bucketWeekdays(groupExpenses);
  const yourDays = bucketWeekdays(yourExpenses);
  const peakDay = pickPeak(days, (day) => day.count * 1e12 + day.totalAmount);
  const yourPeakDay = pickPeak(yourDays, (day) => day.count * 1e12 + day.totalAmount);

  return { days, peakDay, maxCount: peakDay?.count ?? 0, yourDays, yourPeakDay };
}

function getChronotypeBucket(hour: number): keyof PartyWrappedChronotypeBuckets {
  if (hour >= 5 && hour < 12) return "earlyBird";

  if (hour >= 12 && hour < 18) return "afternoon";

  if (hour >= 18 && hour < 22) return "evening";

  return "nightOwl";
}

/** Minutes since 05:00, so the night (22:00–04:59) sorts after the evening. */
function getMinutesIntoLoggingDay(date: Date) {
  return (date.getHours() * 60 + date.getMinutes() - 5 * 60 + 24 * 60) % (24 * 60);
}

function calculateChronotype(
  entries: InvolvedExpense[],
  source: Exclude<PartyWrappedChronotypeSource, "none">,
): PartyWrappedChronotypeResult {
  const hourCounts = Array.from({ length: 24 }, () => 0);

  const buckets: PartyWrappedChronotypeBuckets = {
    earlyBird: 0,
    afternoon: 0,
    evening: 0,
    nightOwl: 0,
  };

  let sampleCount = 0;
  let latestExpense: PartyWrappedLoggedExpense | null = null;
  let earliestExpense: PartyWrappedLoggedExpense | null = null;

  for (const { expense } of entries) {
    const createdAt = getExpenseCreatedAtFromId(expense.id);

    if (!createdAt) continue;

    const hour = createdAt.getHours();
    const logged = { expenseId: expense.id, name: expense.name, createdAt };
    const minutes = getMinutesIntoLoggingDay(createdAt);

    sampleCount += 1;
    hourCounts[hour] += 1;
    buckets[getChronotypeBucket(hour)] += 1;

    if (!latestExpense || minutes > getMinutesIntoLoggingDay(latestExpense.createdAt)) {
      latestExpense = logged;
    }

    if (!earliestExpense || minutes < getMinutesIntoLoggingDay(earliestExpense.createdAt)) {
      earliestExpense = logged;
    }
  }

  const lateCount = buckets.evening + buckets.nightOwl;
  const earlyCount = buckets.earlyBird;
  const nightOwlPercent = sampleCount > 0 ? (lateCount / sampleCount) * 100 : 0;
  const earlyBirdPercent = sampleCount > 0 ? (earlyCount / sampleCount) * 100 : 0;
  let persona: PartyWrappedChronotype = "balanced";

  // A side has to win and carry at least 30% of the logging, so an afternoon-only
  // logger with one late entry stays balanced instead of becoming a night owl.
  if (lateCount > earlyCount && nightOwlPercent >= 30) {
    persona = "night-owl";
  } else if (earlyCount > lateCount && earlyBirdPercent >= 30) {
    persona = "early-bird";
  }

  let peakHour: number | null = null;

  for (const [hour, count] of hourCounts.entries()) {
    if (count > 0 && (peakHour === null || count > hourCounts[peakHour])) {
      peakHour = hour;
    }
  }

  return {
    persona,
    source: sampleCount > 0 ? source : "none",
    sampleCount,
    hourCounts,
    buckets,
    nightOwlPercent,
    earlyBirdPercent,
    peakHour,
    latestExpense,
    earliestExpense,
  };
}

function compareChronologically(left: Expense, right: Expense) {
  const byPaidAt = left.paidAt.getTime() - right.paidAt.getTime();

  if (byPaidAt !== 0) return byPaidAt;

  const byCreatedAt =
    (getExpenseCreatedAtFromId(left.id)?.getTime() ?? 0) -
    (getExpenseCreatedAtFromId(right.id)?.getTime() ?? 0);

  return byCreatedAt || left.id.localeCompare(right.id);
}

interface BalanceTracker {
  balance: number;
  startingBalance: number;
  lastNonZeroSign: -1 | 0 | 1;
  flipCount: number;
  positiveMs: number;
  negativeMs: number;
  evenMs: number;
  peakPositiveBalance: number;
  deepestNegativeBalance: number;
}

function calculateBalanceTimeline({
  expenses,
  participants,
  currentParticipantId,
  yearStart,
  yearEnd,
  now,
}: {
  expenses: Expense[];
  participants: Record<ParticipantId, PartyParticipant>;
  currentParticipantId: ParticipantId;
  yearStart: Date;
  yearEnd: Date;
  now: Date;
}): PartyWrappedBalanceTimeline {
  const participantIds = new Set(Object.keys(participants));
  const windowEndTime = Math.max(yearStart.getTime(), Math.min(now.getTime(), yearEnd.getTime()));
  const windowEnd = new Date(windowEndTime);
  const trackers = new Map<ParticipantId, BalanceTracker>();

  for (const participantId of participantIds) {
    trackers.set(participantId, {
      balance: 0,
      startingBalance: 0,
      lastNonZeroSign: 0,
      flipCount: 0,
      positiveMs: 0,
      negativeMs: 0,
      evenMs: 0,
      peakPositiveBalance: 0,
      deepestNegativeBalance: 0,
    });
  }

  function applyExpense(expense: Expense) {
    for (const [participantId, delta] of getExpenseBalanceDeltas(expense, participantIds)) {
      const tracker = trackers.get(participantId);

      if (tracker) tracker.balance += delta;
    }
  }

  const windowExpenses: Expense[] = [];

  for (const expense of expenses) {
    const time = expense.paidAt.getTime();

    if (time < yearStart.getTime()) {
      applyExpense(expense);
    } else if (time <= windowEndTime && time < yearEnd.getTime()) {
      windowExpenses.push(expense);
    }
  }

  windowExpenses.sort(compareChronologically);

  for (const tracker of trackers.values()) {
    tracker.startingBalance = tracker.balance;
    tracker.lastNonZeroSign = tracker.balance > 0 ? 1 : tracker.balance < 0 ? -1 : 0;
    tracker.peakPositiveBalance = Math.max(0, tracker.balance);
    tracker.deepestNegativeBalance = Math.min(0, tracker.balance);
  }

  function accumulate(intervalMs: number) {
    if (intervalMs <= 0) return;

    for (const tracker of trackers.values()) {
      if (tracker.balance > 0) tracker.positiveMs += intervalMs;
      else if (tracker.balance < 0) tracker.negativeMs += intervalMs;
      else tracker.evenMs += intervalMs;
    }
  }

  let cursor = yearStart.getTime();
  let balanceFlipCount = 0;

  for (const expense of windowExpenses) {
    const time = expense.paidAt.getTime();

    accumulate(time - cursor);
    cursor = Math.max(cursor, time);
    applyExpense(expense);

    let flippedOnExpense = false;

    for (const tracker of trackers.values()) {
      tracker.peakPositiveBalance = Math.max(tracker.peakPositiveBalance, tracker.balance);
      tracker.deepestNegativeBalance = Math.min(tracker.deepestNegativeBalance, tracker.balance);

      const sign: -1 | 0 | 1 = tracker.balance > 0 ? 1 : tracker.balance < 0 ? -1 : 0;

      if (sign !== 0) {
        if (
          !expense.isTransfer &&
          tracker.lastNonZeroSign !== 0 &&
          sign !== tracker.lastNonZeroSign
        ) {
          tracker.flipCount += 1;
          flippedOnExpense = true;
        }

        tracker.lastNonZeroSign = sign;
      }
    }

    if (flippedOnExpense) balanceFlipCount += 1;
  }

  accumulate(windowEndTime - cursor);

  const windowMs = windowEndTime - yearStart.getTime();
  const toPercent = (ms: number) => (windowMs > 0 ? (ms / windowMs) * 100 : 0);

  const ranked: PartyWrappedBalanceTime[] = Array.from(trackers, ([participantId, tracker]) => ({
    participantId,
    name: participants[participantId]?.name ?? participantId,
    positiveMs: tracker.positiveMs,
    negativeMs: tracker.negativeMs,
    evenMs: tracker.evenMs,
    positiveDays: tracker.positiveMs / DAY_MS,
    negativeDays: tracker.negativeMs / DAY_MS,
    positivePercent: toPercent(tracker.positiveMs),
    negativePercent: toPercent(tracker.negativeMs),
    startingBalance: tracker.startingBalance,
    endingBalance: tracker.balance,
    peakPositiveBalance: tracker.peakPositiveBalance,
    deepestNegativeBalance: tracker.deepestNegativeBalance,
    flipCount: tracker.flipCount,
  }));

  ranked.sort(
    (left, right) =>
      right.positiveMs - left.positiveMs ||
      left.negativeMs - right.negativeMs ||
      left.name.localeCompare(right.name),
  );

  const byNegative = ranked.filter((entry) => entry.negativeMs > 0);

  byNegative.sort(
    (left, right) =>
      right.negativeMs - left.negativeMs ||
      left.deepestNegativeBalance - right.deepestNegativeBalance ||
      left.name.localeCompare(right.name),
  );

  const byPositive = ranked.filter((entry) => entry.positiveMs > 0);

  byPositive.sort(
    (left, right) =>
      right.positiveMs - left.positiveMs ||
      right.peakPositiveBalance - left.peakPositiveBalance ||
      left.name.localeCompare(right.name),
  );

  const openTabAmount = ranked.reduce(
    (sum, entry) => sum + (entry.endingBalance > 0 ? entry.endingBalance : 0),
    0,
  );

  const debtors = ranked.filter((entry) => entry.endingBalance < 0);

  debtors.sort(
    (left, right) =>
      left.endingBalance - right.endingBalance ||
      left.deepestNegativeBalance - right.deepestNegativeBalance ||
      left.name.localeCompare(right.name),
  );

  const creditors = ranked.filter((entry) => entry.endingBalance > 0);

  creditors.sort(
    (left, right) =>
      right.endingBalance - left.endingBalance ||
      right.peakPositiveBalance - left.peakPositiveBalance ||
      left.name.localeCompare(right.name),
  );

  const flipRanking = ranked.filter((entry) => entry.flipCount > 0);

  flipRanking.sort(
    (left, right) =>
      right.flipCount - left.flipCount ||
      right.positiveMs + right.negativeMs - (left.positiveMs + left.negativeMs) ||
      left.name.localeCompare(right.name),
  );

  const currentParticipant =
    ranked.find((entry) => entry.participantId === currentParticipantId) ?? null;

  return {
    windowStart: yearStart,
    windowEnd,
    windowMs,
    windowDays: windowMs / DAY_MS,
    participants: ranked,
    mostTimePositive: byPositive.at(0) ?? null,
    mostTimeNegative: byNegative.at(0) ?? null,
    currentParticipant,
    openTabAmount,
    balanceFlipCount,
    flipRanking,
    nextPayer: debtors.at(0) ?? null,
    topCreditor: creditors.at(0) ?? null,
  };
}

function pickLargestEntry(amounts: Record<ParticipantId, number>): [ParticipantId, number] | null {
  let largest: [ParticipantId, number] | null = null;

  for (const [participantId, amount] of Object.entries(amounts)) {
    if (amount > 0 && (!largest || amount > largest[1])) {
      largest = [participantId, amount];
    }
  }

  return largest;
}

/**
 * Localized default names generated by `transfer-debt` before a structured `transferKind`
 * field existed on `Expense`. Matched case-insensitively to separate moved debts from direct
 * paybacks in existing 2026 documents.
 */
const CROSS_GROUP_OUT_NAMES = new Set([
  "debt transfer to another party",
  "transferencia de deuda a otro grupo",
]);

const CROSS_GROUP_IN_NAMES = new Set([
  "debt transfer from another party",
  "transferencia de deuda desde otro grupo",
]);

type TransferCategory = "settlement" | "cross-group-out" | "cross-group-in";

function classifyTransferExpense(
  expense: Pick<Expense, "name" | "transferKind">,
): TransferCategory {
  if (expense.transferKind !== undefined) return expense.transferKind;

  const normalized = expense.name.trim().toLowerCase();

  if (CROSS_GROUP_OUT_NAMES.has(normalized)) return "cross-group-out";

  if (CROSS_GROUP_IN_NAMES.has(normalized)) return "cross-group-in";

  return "settlement";
}

function calculateSettlements(
  transfers: Expense[],
  participantId: ParticipantId,
  getName: (participantId: ParticipantId) => string,
): PartyWrappedSettlements {
  const settlers = new Map<ParticipantId, PartyWrappedSettler>();
  let settlementCount = 0;
  let totalAmount = 0;
  let biggestSettlement: PartyWrappedSettlement | null = null;
  let userSettledCount = 0;
  let userSettledAmount = 0;
  let userPaidCount = 0;
  let userReceivedCount = 0;

  let crossGroupCount = 0;
  let crossGroupTotalAmount = 0;
  let crossGroupOutCount = 0;
  let crossGroupOutAmount = 0;
  let crossGroupInCount = 0;
  let crossGroupInAmount = 0;
  let biggestCrossGroup: PartyWrappedSettlement | null = null;

  for (const transfer of transfers) {
    const amount = getExpenseTotalAmount(transfer);
    const paidByTop = pickLargestEntry(transfer.paidBy);
    const shareTop = pickLargestEntry(getExpenseUnitShares(transfer));
    const category = classifyTransferExpense(transfer);

    if (category !== "settlement") {
      crossGroupCount += 1;
      crossGroupTotalAmount += amount;

      if (category === "cross-group-out") {
        crossGroupOutCount += 1;
        crossGroupOutAmount += amount;
      } else {
        crossGroupInCount += 1;
        crossGroupInAmount += amount;
      }

      // On the destination party (`cross-group-in`), `paidBy` holds the creditor and `shares`
      // holds the debtor to carry the debt forward — normalize so `from` is always the debtor.
      const debtor = category === "cross-group-in" ? shareTop : paidByTop;
      const creditor = category === "cross-group-in" ? paidByTop : shareTop;

      if (
        debtor &&
        creditor &&
        (!biggestCrossGroup ||
          amount > biggestCrossGroup.amount ||
          (amount === biggestCrossGroup.amount && transfer.paidAt < biggestCrossGroup.paidAt))
      ) {
        biggestCrossGroup = {
          expenseId: transfer.id,
          fromId: debtor[0],
          fromName: getName(debtor[0]),
          toId: creditor[0],
          toName: getName(creditor[0]),
          amount,
          paidAt: transfer.paidAt,
        };
      }

      continue;
    }

    settlementCount += 1;
    totalAmount += amount;

    if (paidByTop) {
      const settler = settlers.get(paidByTop[0]) ?? {
        participantId: paidByTop[0],
        name: getName(paidByTop[0]),
        count: 0,
        totalAmount: 0,
      };

      settler.count += 1;
      settler.totalAmount += amount;
      settlers.set(paidByTop[0], settler);
    }

    if (
      paidByTop &&
      shareTop &&
      (!biggestSettlement ||
        amount > biggestSettlement.amount ||
        (amount === biggestSettlement.amount && transfer.paidAt < biggestSettlement.paidAt))
    ) {
      biggestSettlement = {
        expenseId: transfer.id,
        fromId: paidByTop[0],
        fromName: getName(paidByTop[0]),
        toId: shareTop[0],
        toName: getName(shareTop[0]),
        amount,
        paidAt: transfer.paidAt,
      };
    }

    const userPaid = (transfer.paidBy[participantId] ?? 0) > 0;
    const userReceived = shareTop?.[0] === participantId;

    if (userPaid) userPaidCount += 1;

    if (userReceived) userReceivedCount += 1;

    if (userPaid || userReceived) {
      userSettledCount += 1;
      userSettledAmount += amount;
    }
  }

  const rankedSettlers = Array.from(settlers.values());

  rankedSettlers.sort(
    (left, right) =>
      right.count - left.count ||
      right.totalAmount - left.totalAmount ||
      left.name.localeCompare(right.name),
  );

  return {
    count: settlementCount,
    totalAmount,
    biggestSettlement,
    topSettler: rankedSettlers.at(0) ?? null,
    userSettledCount,
    userSettledAmount,
    userPaidCount,
    userReceivedCount,
    crossGroupCount,
    crossGroupTotalAmount,
    crossGroupOutCount,
    crossGroupOutAmount,
    crossGroupInCount,
    crossGroupInAmount,
    biggestCrossGroup,
  };
}

function calculateCountdown(
  year: number,
  yearStart: Date,
  yearEnd: Date,
  now: Date,
): PartyWrappedCountdown {
  const startMs = yearStart.getTime();
  const endMs = yearEnd.getTime();
  const nowMs = now.getTime();
  const isYearInProgress = nowMs >= startMs && nowMs < endMs;
  const totalDaysInYear = Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const yearStartUtc = Date.UTC(year, 0, 1);
  const rawDayOfYear = Math.floor((todayUtc - yearStartUtc) / DAY_MS) + 1;
  const dayOfYear = Math.min(totalDaysInYear, Math.max(1, rawDayOfYear));
  const elapsedRatio = Math.min(1, Math.max(0, (nowMs - startMs) / Math.max(1, endMs - startMs)));

  return {
    isYearInProgress,
    yearEndsAtMs: endMs,
    capturedAtMs: nowMs,
    dayOfYear,
    totalDaysInYear,
    yearElapsedPercent: Math.round(elapsedRatio * 100),
  };
}
