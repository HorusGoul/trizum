import { plural, t } from "@lingui/core/macro";
import {
  getWrappedCountdownParts,
  type PartyWrappedResult,
  type PartyWrappedWeekday,
} from "#src/lib/partyWrapped.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import {
  WRAPPED_CHRONOTYPE_PALETTES,
  WRAPPED_PALETTES,
  WRAPPED_SLIDE_IDS,
  type WrappedPalette,
  type WrappedShareBar,
  type WrappedShareCard,
  type WrappedShareRankRow,
  type WrappedShareVisual,
  type WrappedSlideId,
} from "./wrappedTheme.ts";

export interface WrappedFormatters {
  money: (amount: number) => string;
  /** Whole units for big hero numbers, such as €1,204. */
  moneyRounded: (amount: number) => string;
  number: (value: number) => string;
  /** Takes 0–100. */
  percent: (value: number) => string;
  monthShort: (month: number) => string;
  monthLong: (month: number) => string;
  weekdayShort: (weekday: PartyWrappedWeekday) => string;
  weekdayLong: (weekday: PartyWrappedWeekday) => string;
  hour: (hour: number) => string;
  time: (date: Date) => string;
  date: (date: Date) => string;
}

/** A Monday, so `weekday` 0–6 maps onto real dates for Intl. */
const REFERENCE_MONDAY = new Date(2026, 0, 5, 12);

export function createWrappedFormatters(locale: string, currency: CurrencyCode): WrappedFormatters {
  function createMoneyFormatter(fractionDigits: number) {
    try {
      // Amounts match CurrencyText, which formats every currency the Spanish way.
      return new Intl.NumberFormat("es-ES", {
        style: "currency",
        currency,
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
      });
    } catch {
      return null;
    }
  }

  const moneyFormat = createMoneyFormatter(2);
  const moneyRoundedFormat = createMoneyFormatter(0);
  const numberFormat = new Intl.NumberFormat(locale);

  const percentFormat = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 0,
  });

  const monthShortFormat = new Intl.DateTimeFormat(locale, { month: "short" });
  const monthLongFormat = new Intl.DateTimeFormat(locale, { month: "long" });
  const weekdayShortFormat = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const weekdayLongFormat = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const hourFormat = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  // 12-hour locales emit "11 PM" with `hour: "numeric"`, while 24-hour locales emit a bare "23";
  // fall back to `timeFormat` ("23:00") so 24-hour peak hours read clearly as a time of day.
  const uses12HourClock = hourFormat.resolvedOptions().hour12 === true;

  const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase(locale) + value.slice(1);

  const weekdayDate = (weekday: number) =>
    new Date(REFERENCE_MONDAY.getFullYear(), 0, REFERENCE_MONDAY.getDate() + weekday, 12);

  return {
    money: (amount) =>
      moneyFormat?.format(amount / 100) ?? `${(amount / 100).toFixed(2)} ${currency}`,
    moneyRounded: (amount) =>
      moneyRoundedFormat?.format(Math.round(amount / 100)) ??
      `${Math.round(amount / 100)} ${currency}`,
    number: (value) => numberFormat.format(value),
    percent: (value) => percentFormat.format(value / 100),
    monthShort: (month) =>
      capitalize(monthShortFormat.format(new Date(2026, month, 1))).replace(".", ""),
    monthLong: (month) => capitalize(monthLongFormat.format(new Date(2026, month, 1))),
    weekdayShort: (weekday) =>
      capitalize(weekdayShortFormat.format(weekdayDate(weekday))).replace(".", ""),
    weekdayLong: (weekday) => capitalize(weekdayLongFormat.format(weekdayDate(weekday))),
    hour: (hour) => {
      const date = new Date(2026, 0, 1, hour, 0);

      return uses12HourClock ? hourFormat.format(date) : timeFormat.format(date);
    },
    time: (date) => timeFormat.format(date),
    date: (date) => dateFormat.format(date),
  };
}

export interface WrappedPartyInfo {
  name: string;
  symbol: string;
}

export function getWrappedPartyLabel(party: WrappedPartyInfo) {
  return [party.symbol, party.name].filter(Boolean).join(" ");
}

export function getWrappedSlidePalette(
  slideId: WrappedSlideId,
  wrapped: PartyWrappedResult,
): WrappedPalette {
  if (slideId === "chronotype" && wrapped.chronotype.persona === "early-bird") {
    return WRAPPED_CHRONOTYPE_PALETTES.sunrise;
  }

  return WRAPPED_PALETTES[slideId];
}

function getChronotypeHeadline(wrapped: PartyWrappedResult) {
  switch (wrapped.chronotype.persona) {
    case "night-owl":
      return t({
        comment: "Wrapped poster headline when the user mostly logs expenses late at night",
        message: "Certified night owl 🦉",
      });
    case "early-bird":
      return t({
        comment: "Wrapped poster headline when the user mostly logs expenses in the morning",
        message: "Early bird energy 🐦",
      });
    case "balanced":
      return wrapped.chronotype.sampleCount > 0
        ? t({
            comment: "Wrapped poster headline when expense logging is spread across the day",
            message: "Round-the-clock logger ⏱️",
          })
        : t`No logging times to read yet`;
  }
}

/** The starburst on the clock: the share of logs that earned the persona. */
export function getWrappedChronotypeSticker(
  wrapped: PartyWrappedResult,
  format: WrappedFormatters,
) {
  const { persona, nightOwlPercent, earlyBirdPercent } = wrapped.chronotype;

  if (persona === "night-owl") {
    const percent = format.percent(nightOwlPercent);

    return t({
      comment: "Wrapped sticker: share of expenses logged between 18:00 and 04:59. Keep it short",
      message: `${percent} after dark`,
    });
  }

  if (persona === "early-bird") {
    const percent = format.percent(earlyBirdPercent);

    return t({
      comment: "Wrapped sticker: share of expenses logged between 05:00 and 11:59. Keep it short",
      message: `${percent} before noon`,
    });
  }

  return t({
    comment: "Wrapped sticker when morning and night logging are balanced. Keep it short",
    message: "Perfectly balanced",
  });
}

function formatDays(days: number) {
  const count = Math.round(days);

  return plural(count, { one: "# day", other: "# days" });
}

/**
 * The copy and share card for every slide. The live slides read their copy from here too,
 * so a share card always says what the screen said.
 */
export function buildWrappedShareCards({
  wrapped,
  party,
  format,
}: {
  wrapped: PartyWrappedResult;
  party: WrappedPartyInfo;
  format: WrappedFormatters;
}): WrappedShareCard[] {
  const year = wrapped.year;
  const partyLabel = getWrappedPartyLabel(party);
  const partyName = party.name;

  const brand = t({
    comment: "Branding on Wrapped share images; trizum is the app name",
    message: `trizum · ${year} Wrapped`,
  });

  function card(
    slideId: WrappedSlideId,
    content: { eyebrow: string; headline: string; visual: WrappedShareVisual; lines: string[] },
  ): WrappedShareCard {
    const slideIndex = WRAPPED_SLIDE_IDS.indexOf(slideId);

    const shareTitle = t({
      comment: "Title of a shared Wrapped image: party label and year",
      message: `${partyLabel} · ${year} Wrapped`,
    });

    return {
      slideId,
      slideIndex,
      year,
      palette: getWrappedSlidePalette(slideId, wrapped),
      eyebrow: content.eyebrow,
      headline: content.headline,
      partyLabel,
      brand,
      visual: content.visual,
      shareTitle,
      shareText: [content.headline, ...content.lines, `${partyLabel} · ${brand}`]
        .filter(Boolean)
        .join("\n"),
    };
  }

  const {
    summary,
    amounts,
    months,
    groupMonths,
    calendar,
    partners,
    payers,
    weekdays,
    chronotype,
  } = wrapped;

  const { balanceTimeline, settlements, podium, tickerExpenses } = wrapped;
  const currentParticipantId = wrapped.currentParticipant.participantId;

  const youTag = t({
    comment: "Short pill badge next to the viewer's own name in Wrapped rankings",
    message: "You",
  });

  const totalSpent = format.money(summary.totalSpent);
  const totalRounded = format.moneyRounded(summary.totalSpent);
  const expenseCount = format.number(summary.expenseCount);
  const bills = plural(summary.expenseCount, { one: "# bill", other: "# bills" });
  const topPartner = partners.at(0);
  const topPayer = payers.at(0);
  const peakDay = weekdays.peakDay;

  // 0 · Cover
  const cover = card("cover", {
    eyebrow: t({ comment: "Wrapped cover eyebrow", message: `${year} Wrapped` }),
    headline: t({
      comment: "Wrapped cover headline with the party name",
      message: `Your year in ${partyName}`,
    }),
    visual: {
      kind: "cover",
      year: String(year),
      wordmark: t({
        comment: "Display wordmark on the Wrapped cover sticker, after the year",
        message: "Wrapped",
      }),
      partyName,
      symbol: party.symbol,
      ticket: `${bills} · ${totalRounded}`,
    },
    lines: [`${bills} · ${totalSpent}`],
  });

  // 1 · Highest and lowest
  const highest = amounts.highestExpense;
  const lowest = amounts.lowestExpense;
  const highestName = highest?.name ?? "";
  const highestAmount = highest ? format.money(highest.totalAmount) : "";
  const highestShare = format.money(highest?.shareAmount ?? 0);
  const highestDate = highest ? format.date(highest.paidAt) : "";
  const lowestName = lowest?.name ?? "";
  const lowestAmount = lowest ? format.money(lowest.totalAmount) : "";

  const amountsCard = card("amounts", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the user's biggest and smallest bills",
      message: "Your biggest and smallest bills",
    }),
    headline: t({
      comment: "Wrapped poster headline for the biggest and smallest expenses",
      message: "Highest & lowest",
    }),
    visual: {
      kind: "amounts",
      hero: highest
        ? {
            stamp: t({
              comment: "Rubber stamp on the receipt of the user's biggest expense",
              message: "The big one",
            }),
            amount: highestAmount,
            lines: [
              `${highestName} · ${highestDate}`,
              t({
                comment: "Wrapped receipt line: the user's part of the split",
                message: `Your share ${highestShare}`,
              }),
            ],
          }
        : null,
      minor: lowest
        ? {
            label: t({
              comment: "Sticker label for the user's smallest expense",
              message: "The tiny one",
            }),
            amount: lowestAmount,
            title: lowestName,
          }
        : null,
      empty: t`When you join an expense this year, your biggest and smallest bills land here.`,
    },
    lines: [
      highest ? t`The big one: ${highestName} · ${highestAmount}` : "",
      lowest ? t`The tiny one: ${lowestName} · ${lowestAmount}` : "",
    ],
  });

  // 2a · Your biggest paid month
  const peakPaid = months.peakPaidMonth;
  const peakOwed = months.peakOwedMonth;
  const peakPaidMonth = peakPaid ? format.monthLong(peakPaid.month) : "";
  const peakPaidShort = peakPaid ? format.monthShort(peakPaid.month) : "";
  const peakPaidAmount = peakPaid ? format.money(peakPaid.paid) : "";
  const peakOwedMonth = peakOwed ? format.monthLong(peakOwed.month) : "";
  const peakOwedShort = peakOwed ? format.monthShort(peakOwed.month) : "";
  const peakOwedAmount = peakOwed ? format.money(peakOwed.owed) : "";

  const totalPaidByMonth = months.months.reduce((sum, month) => sum + month.paid, 0);
  const totalOwedByMonth = months.months.reduce((sum, month) => sum + month.owed, 0);
  const paidActiveMonths = months.months.filter((month) => month.paid > 0).length;
  const owedActiveMonths = months.months.filter((month) => month.owed > 0).length;

  const peakPaidPercent =
    peakPaid && totalPaidByMonth > 0
      ? format.percent(Math.round((peakPaid.paid / totalPaidByMonth) * 100))
      : "";

  const peakOwedPercent =
    peakOwed && totalOwedByMonth > 0
      ? format.percent(Math.round((peakOwed.owed / totalOwedByMonth) * 100))
      : "";

  const paidBars = months.months.map((month): WrappedShareBar => ({
    label: format.monthShort(month.month).slice(0, 1),
    value: month.paid,
    tone: month === peakPaid ? "peak" : "base",
  }));

  const owedBars = months.months.map((month): WrappedShareBar => ({
    label: format.monthShort(month.month).slice(0, 1),
    value: month.owed,
    tone: month === peakOwed ? "peak" : "base",
  }));

  const paidLine = peakPaid
    ? t({
        comment: "Wrapped share text: month and amount the user paid most. Keep it short",
        message: `Paid most: ${peakPaidShort} · ${peakPaidAmount}`,
      })
    : "";

  const owedLine = peakOwed
    ? t({
        comment: "Wrapped share text: month and amount the user owed most. Keep it short",
        message: `Owed most: ${peakOwedShort} · ${peakOwedAmount}`,
      })
    : "";

  const monthsPaidCard = card("monthsPaid", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the month the user paid the most",
      message: "Your biggest paid month",
    }),
    headline: peakPaid
      ? t({
          comment: "Wrapped poster headline: the month the user paid the most",
          message: `You paid most in ${peakPaidMonth}`,
        })
      : t`No bills paid by you yet`,
    visual: {
      kind: "userMonths",
      mode: "paid",
      bars: paidBars,
      sticker: peakPaid ? format.moneyRounded(peakPaid.paid) : null,
      ticket: peakPaid
        ? paidActiveMonths > 1
          ? t({
              comment:
                "Wrapped ticket under the user's monthly paid chart: exact amount and percent of their yearly paid total",
              message: `${peakPaidAmount} paid by you · ${peakPaidPercent} of your year`,
            })
          : t({
              comment:
                "Wrapped ticket under the user's monthly paid chart when all payments were in one month",
              message: `${peakPaidAmount} paid by you`,
            })
        : null,
      empty: t`Once you pay for a bill this year, your monthly payments land here.`,
      tickers: tickerExpenses.months,
    },
    lines: paidLine ? [paidLine] : [],
  });

  // 2b · Your biggest owed month
  const monthsOwedCard = card("monthsOwed", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the month the user owed the most",
      message: "Your biggest owed month",
    }),
    headline: peakOwed
      ? t({
          comment: "Wrapped poster headline: the month the user owed the most",
          message: `You owed most in ${peakOwedMonth}`,
        })
      : t`Nothing owed this year`,
    visual: {
      kind: "userMonths",
      mode: "owed",
      bars: owedBars,
      sticker: peakOwed ? format.moneyRounded(peakOwed.owed) : null,
      ticket: peakOwed
        ? owedActiveMonths > 1
          ? t({
              comment:
                "Wrapped ticket under the user's monthly owed chart: exact amount and percent of their yearly owed total",
              message: `${peakOwedAmount} owed by you · ${peakOwedPercent} of your year`,
            })
          : t({
              comment:
                "Wrapped ticket under the user's monthly owed chart when all owed amounts were in one month",
              message: `${peakOwedAmount} owed by you`,
            })
        : null,
      empty: t`You covered every bill you joined this year — nothing owed.`,
      tickers: tickerExpenses.monthsOwed,
    },
    lines: owedLine ? [owedLine] : [],
  });

  // 3 · Group peak month & most active during that month
  const peakGroupMonth = groupMonths.peakActivityMonth;
  const peakGroupMonthName = peakGroupMonth ? format.monthLong(peakGroupMonth.month) : "";
  const peakGroupMonthShort = peakGroupMonth ? format.monthShort(peakGroupMonth.month) : "";
  const peakGroupMonthTotal = peakGroupMonth ? format.moneyRounded(peakGroupMonth.totalAmount) : "";
  const peakGroupMonthCount = peakGroupMonth?.expenseCount ?? 0;

  const groupMonthBars = groupMonths.months.map((month): WrappedShareBar => ({
    label: format.monthShort(month.month).slice(0, 1),
    value: month.expenseCount,
    tone: month === peakGroupMonth ? "peak" : "base",
  }));

  const peakMonthTopActive = (peakGroupMonth?.topParticipants ?? []).slice(0, 3);
  const peakMonthMaxAmount = peakMonthTopActive.at(0)?.totalShare ?? 0;

  const groupMonthsCard = card("groupMonths", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the group's busiest month overall",
      message: "Group peak month",
    }),
    headline: peakGroupMonth
      ? t({
          comment: "Wrapped poster headline naming the month the whole group was most active",
          message: `The group peaked in ${peakGroupMonthName}`,
        })
      : t`A quiet year for the group`,
    visual: {
      kind: "groupMonths",
      bars: groupMonthBars,
      sticker: peakGroupMonth ? `${format.number(peakGroupMonthCount)}×` : null,
      receiptHeader: peakGroupMonth
        ? t({
            comment:
              "Header of the receipt listing who was most active during the group's busiest month",
            message: `Most active in ${peakGroupMonthShort} · ${peakGroupMonthTotal}`,
          })
        : "",
      topActive: peakMonthTopActive.map((person, index) => {
        const amount = person.totalShare;

        return {
          rank: index + 1,
          participantId: person.participantId,
          name: person.name,
          value: format.moneyRounded(amount),
          ratio: peakMonthMaxAmount > 0 ? amount / peakMonthMaxAmount : 0,
          youTag: person.participantId === currentParticipantId ? youTag : undefined,
        };
      }),
      empty: t`Once the group adds bills this year, your busiest month shows up here.`,
      tickers: tickerExpenses.groupMonths,
    },
    lines: peakGroupMonth
      ? [
          `${peakGroupMonthName} · ${plural(peakGroupMonthCount, {
            one: "# bill",
            other: "# bills",
          })} · ${peakGroupMonthTotal}`,
        ]
      : [],
  });

  // 3b · Year calendar — every active day across all 12 months
  const activeDayLabel = plural(calendar.activeDayCount, {
    one: "# active day",
    other: "# active days",
  });

  const activeMonthLabel = plural(calendar.activeMonthCount, {
    one: "# month",
    other: "# months",
  });

  const yearBillsLabel = plural(calendar.totalExpenseCount, {
    one: "# bill",
    other: "# bills",
  });

  const maxDayCountStr = format.number(calendar.maxDayExpenseCount);

  const yearCalendarCard = card("yearCalendar", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the 12-month group activity calendar",
      message: "Your year in days",
    }),
    headline:
      calendar.totalExpenseCount > 0
        ? t({
            comment: "Wrapped poster headline showing the total group bills logged across the year",
            message: `${yearBillsLabel} in ${year}`,
          })
        : t`A quiet calendar`,
    visual: {
      kind: "yearCalendar",
      year: String(year),
      months: calendar.months.map((month) => ({
        label: format.monthShort(month.month),
        daysInMonth: month.daysInMonth,
        firstWeekday: month.firstWeekday,
        activeDays: month.activeDays,
        expenseCount: month.expenseCount,
      })),
      headerLabel: t({
        comment: "Header inside the 12-month calendar card showing the year",
        message: `${year} activity`,
      }),
      headerBadge:
        calendar.maxDayExpenseCount > 1
          ? t({
              comment:
                "Compact label on the 12-month calendar showing the busiest single day's bill count",
              message: `Max ${maxDayCountStr} / day`,
            })
          : calendar.activeMonthCount > 0
            ? activeMonthLabel
            : null,
      maxDayCount: calendar.maxDayExpenseCount,
      legendLess: t({
        comment: "Low end of the GitHub-style calendar heatmap legend",
        message: "Less",
      }),
      legendMore: t({
        comment: "High end of the GitHub-style calendar heatmap legend",
        message: "More",
      }),
      ticket:
        calendar.totalExpenseCount > 0
          ? t({
              comment:
                "Wrapped ticket under the 12-month calendar showing distinct active days and active months",
              message: `${activeDayLabel} across ${activeMonthLabel}`,
            })
          : null,
      empty: t`Once the group logs bills this year, every active day lights up here.`,
    },
    lines:
      calendar.totalExpenseCount > 0
        ? [`${yearBillsLabel} · ${activeDayLabel} · ${activeMonthLabel}`]
        : [],
  });

  // 4 · Partners in crime
  const topPartnerName = topPartner?.name ?? "";
  const topPartnerCount = topPartner?.sharedExpenseCount ?? 0;
  const topPartnerPercent = format.percent(topPartner?.percentOfYourExpenses ?? 0);

  const partnersCard = card("partners", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the people the user shared most expenses with",
      message: "Partners in crime",
    }),
    headline: topPartner
      ? t({
          comment: "Wrapped poster headline over the user's most frequent expense partner",
          message: "Your ride or die",
        })
      : t`A solo mission this year`,
    visual: {
      kind: "ranking",
      variant: "partners",
      subtitle: topPartner
        ? t({
            comment: "Subtitle under 'Your ride or die' clarifying it counts shared bills",
            message: "Who you split the most bills with",
          })
        : null,
      stamp: null,
      leader: topPartner
        ? {
            name: topPartnerName,
            badge: plural(topPartnerCount, { one: "# bill", other: "# bills" }),
            detail: t({
              comment: "Wrapped: share of the user's bills they split with their top partner",
              message: `Shared ${topPartnerPercent} of your bills`,
            }),
          }
        : null,
      rows: partners.slice(1, 4).map((partner, index) => ({
        rank: index + 2,
        participantId: partner.participantId,
        name: partner.name,
        value: plural(partner.sharedExpenseCount, { one: "# bill", other: "# bills" }),
        ratio: topPartnerCount > 0 ? partner.sharedExpenseCount / topPartnerCount : 0,
      })),
      empty: t`Split an expense with someone and they'll show up here.`,
    },
    lines: topPartner
      ? [
          `${topPartnerName} · ${plural(topPartnerCount, {
            one: "# bill together",
            other: "# bills together",
          })}`,
        ]
      : [],
  });

  // 5 · Group banker
  const topPayerName = topPayer?.name ?? "";
  const topPayerTimes = topPayer?.timesPaid ?? 0;
  const topPayerTotal = format.money(topPayer?.totalPaid ?? 0);

  const bankerRunnerUps = payers.slice(1, 5).map((payer, index) => ({
    rank: index + 2,
    participantId: payer.participantId,
    name: payer.name,
    value: `${format.number(payer.timesPaid)}×`,
    ratio: topPayerTimes > 0 ? payer.timesPaid / topPayerTimes : 0,
    youTag: payer.participantId === currentParticipantId ? youTag : undefined,
  }));

  // If the viewer ranked #6+ (or paid 0×), pin them into the final race row so they see where they stand.
  const viewerPayerIndex = payers.findIndex(
    (payer) => payer.participantId === currentParticipantId,
  );

  if (topPayer && viewerPayerIndex >= 5) {
    const viewerPayer = payers[viewerPayerIndex];

    bankerRunnerUps[bankerRunnerUps.length - 1] = {
      rank: viewerPayerIndex + 1,
      participantId: viewerPayer.participantId,
      name: viewerPayer.name,
      value: `${format.number(viewerPayer.timesPaid)}×`,
      ratio: topPayerTimes > 0 ? viewerPayer.timesPaid / topPayerTimes : 0,
      youTag,
    };
  } else if (topPayer && viewerPayerIndex === -1) {
    const viewerRow = {
      rank: payers.length + 1,
      participantId: currentParticipantId,
      name: wrapped.currentParticipant.name,
      value: `${format.number(0)}×`,
      ratio: 0,
      youTag,
    };

    if (bankerRunnerUps.length < 4) bankerRunnerUps.push(viewerRow);
    else bankerRunnerUps[bankerRunnerUps.length - 1] = viewerRow;
  }

  const bankerCard = card("banker", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for who paid the most times",
      message: "The group banker",
    }),
    headline: topPayer
      ? t({
          comment: "Wrapped poster headline over the person who paid most often",
          message: "Always grabbing the check",
        })
      : t`Nobody has paid for anything yet`,
    visual: {
      kind: "ranking",
      variant: "banker",
      stamp: t({
        comment: "Rubber stamp on the voucher of the person who paid most often",
        message: "VIP payer",
      }),
      leader: topPayer
        ? {
            name: topPayerName,
            badge: `${format.number(topPayerTimes)}×`,
            detail: t({
              comment: "Wrapped: total the top payer paid for the group. Keep it short",
              message: `${topPayerTotal} fronted`,
            }),
            youTag: topPayer.participantId === currentParticipantId ? youTag : undefined,
          }
        : null,
      rows: bankerRunnerUps,
      empty: t`Nobody has paid for anything yet`,
    },
    lines: topPayer
      ? [
          plural(topPayerTimes, {
            one: `${topPayerName} paid # time`,
            other: `${topPayerName} paid # times`,
          }),
          t`${topPayerTotal} fronted`,
        ]
      : [],
  });

  // 5 · Weekdays
  const peakDayName = peakDay ? format.weekdayLong(peakDay.weekday) : "";
  const peakDayAmount = format.money(peakDay?.totalAmount ?? 0);
  const yourPeakDay = weekdays.yourPeakDay;
  const yourPeakDayName = yourPeakDay ? format.weekdayLong(yourPeakDay.weekday) : "";
  const yourPeakDayCount = yourPeakDay ? format.number(yourPeakDay.count) : "";

  const weekdayTicket = peakDay
    ? t({
        comment: "Wrapped ticket: the busiest weekday and what was spent on it. Keep it short",
        message: `${peakDayName} · ${peakDayAmount} spent`,
      })
    : "";

  const yourWeekdayTicket = !yourPeakDay
    ? ""
    : peakDay && yourPeakDay.weekday === peakDay.weekday
      ? yourPeakDay.count === peakDay.count
        ? plural(yourPeakDay.count, {
            one: "You were in that one too",
            other: "You were in all #",
          })
        : plural(yourPeakDay.count, {
            one: "You were in 1 of them",
            other: "You were in # of them",
          })
      : t({
          comment: "Wrapped ticket line when the viewer's busiest weekday differs from the group's",
          message: `Yours was ${yourPeakDayName} · ${yourPeakDayCount}×`,
        });

  const weekdayTickets = [weekdayTicket, yourWeekdayTicket].filter(Boolean);

  const weekdaysCard = card("weekdays", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for activity by day of the week",
      message: "Busiest day of the week",
    }),
    headline: peakDay
      ? t({
          comment: "Wrapped poster headline naming the day of the week with most expenses",
          message: `${peakDayName} owned your wallet`,
        })
      : t`Every day was a quiet day`,
    visual: {
      kind: "weekdays",
      bars: weekdays.days.map((day) => ({
        label: format.weekdayShort(day.weekday).slice(0, 1),
        value: day.count,
        tone: day === peakDay ? "peak" : "base",
      })),
      sticker: peakDay ? `${format.number(peakDay.count)}×` : null,
      ticket: weekdayTickets,
      tickers: tickerExpenses.weekdays,
    },
    lines: weekdayTickets,
  });

  // 6 · Chronotype
  const isEarlyBird = chronotype.persona === "early-bird";
  const peakHour = chronotype.peakHour === null ? "—" : format.hour(chronotype.peakHour);
  const highlightLog = isEarlyBird ? chronotype.earliestExpense : chronotype.latestExpense;
  const highlightTime = highlightLog ? format.time(highlightLog.createdAt) : "—";
  const highlightName = highlightLog?.name ?? "";
  const chronotypeSticker = getWrappedChronotypeSticker(wrapped, format);

  const peakHourTicket = t({
    comment: "Wrapped ticket: hour of day with most logged expenses. Keep it short",
    message: `Peak hour · ${peakHour}`,
  });

  const logTicket = isEarlyBird
    ? t({
        comment: "Wrapped ticket: the earliest time of day the user logged an expense",
        message: `Earliest log · ${highlightTime}`,
      })
    : t({
        comment: "Wrapped ticket: the latest time of night the user logged an expense",
        message: `Latest log · ${highlightTime}`,
      });

  const chronotypeCard = card("chronotype", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for logging time of day",
      message: "Night owl or early bird?",
    }),
    headline: getChronotypeHeadline(wrapped),
    visual: {
      kind: "clock",
      isNight: !isEarlyBird,
      hourCounts: chronotype.hourCounts,
      peakHour: chronotype.peakHour,
      sticker: chronotypeSticker,
      tickets: [peakHourTicket, logTicket],
      logName: highlightLog ? highlightName : null,
    },
    lines: [chronotypeSticker, peakHourTicket],
  });

  // 7 · Balances
  const positive = balanceTimeline.mostTimePositive;
  const negative = balanceTimeline.mostTimeNegative;
  const yourBalance = balanceTimeline.currentParticipant;
  const positiveName = positive?.name ?? "";
  const negativeName = negative?.name ?? "";
  const positiveDays = formatDays(positive?.positiveDays ?? 0);
  const negativeDays = formatDays(negative?.negativeDays ?? 0);
  const positivePercent = format.percent(positive?.positivePercent ?? 0);
  const negativePercent = format.percent(negative?.negativePercent ?? 0);
  const viewerIsPositive = positive?.participantId === currentParticipantId;
  const viewerIsNegative = negative?.participantId === currentParticipantId;

  let yourBalanceSummary: string | null = null;

  if (yourBalance && !viewerIsPositive && !viewerIsNegative) {
    const yourPosPct = Math.round(yourBalance.positivePercent);
    const yourNegPct = Math.round(yourBalance.negativePercent);
    const posStr = format.percent(yourPosPct);
    const negStr = format.percent(yourNegPct);

    if (yourPosPct === 0 && yourNegPct === 0) {
      yourBalanceSummary = t({
        comment: "Wrapped ticket on Balances slide when the viewer stayed at zero all year",
        message: "You stayed even all year",
      });
    } else if (yourPosPct >= yourNegPct) {
      yourBalanceSummary = t({
        comment:
          "Wrapped ticket on Balances slide: share of the year the viewer was owed money (in the green)",
        message: `You spent ${posStr} of the year in the green`,
      });
    } else {
      yourBalanceSummary = t({
        comment: "Wrapped ticket on Balances slide: share of the year the viewer owed money",
        message: `You spent ${negStr} of the year owing`,
      });
    }
  }

  const balancesCard = card("balances", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for time spent owed or owing",
      message: "Balance check",
    }),
    headline: positive
      ? t({
          comment: "Wrapped headline naming the participant who was owed money for longest",
          message: `${positiveName} was the group's bank`,
        })
      : negative
        ? t`Someone was living on credit`
        : t`Everyone stayed perfectly even`,
    visual: {
      kind: "duality",
      positive: {
        label: t({
          comment: "Wrapped poster label for the participant owed money for longest",
          message: "The group's bank",
        }),
        name: positive?.name ?? null,
        days: positiveDays,
        caption: t({
          comment: "Wrapped caption under a progress bar. Keep it short",
          message: `${positivePercent} of the year in the green`,
        }),
        empty: t`Nobody was owed money`,
        ratio: (positive?.positivePercent ?? 0) / 100,
        youTag: viewerIsPositive ? youTag : undefined,
      },
      negative: {
        label: t({
          comment: "Wrapped poster label for the participant who owed money for longest",
          message: "Living on credit",
        }),
        name: negative?.name ?? null,
        days: negativeDays,
        caption: t({
          comment: "Wrapped caption under a progress bar. Keep it short",
          message: `${negativePercent} of the year owing`,
        }),
        empty: t`Nobody owed a thing`,
        ratio: (negative?.negativePercent ?? 0) / 100,
        youTag: viewerIsNegative ? youTag : undefined,
      },
      yourSummary: yourBalanceSummary,
    },
    lines: [
      positive ? `${positiveName}: ${t`${positiveDays} in the green`}` : "",
      negative ? `${negativeName}: ${t`${negativeDays} in the red`}` : "",
      yourBalanceSummary ?? "",
    ],
  });

  // 8 · Debts settled (or the infinite-tab debt game when no transfers were logged)
  const settledCount = settlements.count;
  const hasSettlements = settledCount > 0;
  const settledTotal = format.moneyRounded(settlements.totalAmount);
  const biggest = settlements.biggestSettlement;
  const topSettler = settlements.topSettler;
  const topSettlerName = topSettler?.name ?? "";

  const openTabAmount = balanceTimeline.openTabAmount;
  const openTabTotal = format.moneyRounded(openTabAmount);
  const balanceFlipCount = balanceTimeline.balanceFlipCount;
  const flipRanking = balanceTimeline.flipRanking;
  const nextPayer = balanceTimeline.nextPayer;
  const topCreditor = balanceTimeline.topCreditor;
  const nextPayerName = nextPayer?.name ?? "";
  const crossGroupCount = settlements.crossGroupCount;
  const hasCrossGroupTransfers = crossGroupCount > 0;
  const crossGroupTotal = format.moneyRounded(settlements.crossGroupTotalAmount);
  const biggestCrossGroup = settlements.biggestCrossGroup;
  const hasOpenBalance = openTabAmount > 0;
  const isFullySettled = hasSettlements && !hasOpenBalance;
  const isPartiallySettled = hasSettlements && hasOpenBalance;
  const isOpenTab = !hasSettlements && hasOpenBalance;

  const paidBack = t({
    comment: "Wrapped: label under the total amount settled",
    message: "paid back",
  });

  const movedBetweenGroups = t({
    comment: "Wrapped: label under the total amount moved via cross-group debt transfers",
    message: "moved between groups",
  });

  const stillOnTab = t({
    comment: "Wrapped: label under the total open tab when no debts were settled by transfer",
    message: "still on the tab",
  });

  const owedAtEnd = t({
    comment: "Wrapped: label under 0 when balances ended even without any settlement transfers",
    message: "owed at year's end",
  });

  const balanceFlipsStamp = plural(balanceFlipCount, {
    one: "# balance flip ↺",
    other: "# balance flips ↺",
  });

  const openTabSlipAmount =
    nextPayer && topCreditor
      ? Math.min(Math.abs(nextPayer.endingBalance), topCreditor.endingBalance)
      : 0;

  let yourSettledSummary: string | null = null;

  if (hasSettlements) {
    if (settlements.userSettledCount > 0) {
      const yourSettledMoney = format.moneyRounded(settlements.userSettledAmount);

      yourSettledSummary = plural(settlements.userSettledCount, {
        one: `# was yours · ${yourSettledMoney}`,
        other: `# were yours · ${yourSettledMoney}`,
      });
    } else {
      yourSettledSummary = t({
        comment:
          "Wrapped subtitle under total settled amount when none of the transfers involved the viewer",
        message: "None were yours",
      });
    }
  } else if (yourBalance) {
    const ending = yourBalance.endingBalance;

    if (ending > 0) {
      const owedToYou = format.money(ending);

      yourSettledSummary = t({
        comment: "Wrapped subtitle in running-tab mode when the group owes the viewer money",
        message: `Your balance: +${owedToYou}`,
      });
    } else if (ending < 0) {
      const youOwe = format.money(Math.abs(ending));

      yourSettledSummary = t({
        comment: "Wrapped subtitle in running-tab mode when the viewer owes the group money",
        message: `Your balance: -${youOwe}`,
      });
    } else {
      yourSettledSummary = t({
        comment: "Wrapped subtitle in running-tab mode when the viewer's balance is zero",
        message: "Your balance: even",
      });
    }
  }

  // Ranked leaderboard of balance flips for running-tab groups (top 3, pinning viewer if outside top 3).
  let flipsLeaderboard: { label: string; rows: WrappedShareRankRow[] } | null = null;

  if (!hasSettlements && flipRanking.length > 0) {
    const maxFlips = flipRanking[0].flipCount;

    const rows = flipRanking.slice(0, 3).map((entry, index) => ({
      rank: index + 1,
      participantId: entry.participantId,
      name: entry.name,
      value: `${format.number(entry.flipCount)}×`,
      ratio: maxFlips > 0 ? entry.flipCount / maxFlips : 0,
      youTag: entry.participantId === currentParticipantId ? youTag : undefined,
    }));

    const viewerFlipIndex = flipRanking.findIndex(
      (entry) => entry.participantId === currentParticipantId,
    );

    if (viewerFlipIndex >= 3) {
      const viewerEntry = flipRanking[viewerFlipIndex];

      rows[rows.length - 1] = {
        rank: viewerFlipIndex + 1,
        participantId: viewerEntry.participantId,
        name: viewerEntry.name,
        value: `${format.number(viewerEntry.flipCount)}×`,
        ratio: maxFlips > 0 ? viewerEntry.flipCount / maxFlips : 0,
        youTag,
      };
    }

    flipsLeaderboard = {
      label: t({
        comment: "Wrapped receipt header ranking who flipped across zero balance the most",
        message: "Most balance flips",
      }),
      rows,
    };
  }

  const settledCard = card("settled", {
    eyebrow: hasSettlements
      ? t({
          comment: "Wrapped slide eyebrow for transfers that settled debts",
          message: "Debts settled",
        })
      : t({
          comment: "Wrapped slide eyebrow when a group plays the running-tab game without settling",
          message: "The debt game",
        }),
    headline: isFullySettled
      ? t({
          comment: "Wrapped poster headline when debts were settled and no balance remains",
          message: "All squared up",
        })
      : isPartiallySettled
        ? t({
            comment:
              "Wrapped poster headline when some repayments were logged but a balance still remains",
            message: "Still settling up",
          })
        : isOpenTab
          ? t({
              comment:
                "Wrapped poster headline when no debts were settled and a running tab remains",
              message: "The tab stays open",
            })
          : t({
              comment: "Wrapped poster headline when balances ended at zero without any transfers",
              message: "Naturally even",
            }),
    visual: {
      kind: "settled",
      stamp: isFullySettled
        ? plural(settledCount, { one: "# debt settled ✓", other: "# debts settled ✓" })
        : isPartiallySettled
          ? t({
              comment:
                "Rubber stamp when some repayments happened but an open balance still remains",
              message: `${openTabTotal} still open`,
            })
          : balanceFlipCount > 0
            ? balanceFlipsStamp
            : isOpenTab
              ? t({
                  comment: "Rubber stamp when no debts were settled and a tab is still open",
                  message: "Tab still open",
                })
              : t({
                  comment: "Rubber stamp when balances ended even with zero transfers",
                  message: "0 transfers ✓",
                }),
      amount: hasSettlements ? settledTotal : openTabTotal,
      amountLabel: hasSettlements ? paidBack : isOpenTab ? stillOnTab : owedAtEnd,
      yourSummary: yourSettledSummary,
      slip: hasSettlements
        ? biggest
          ? {
              label: t({
                comment: "Wrapped transfer slip: the largest single settlement",
                message: "Biggest payback",
              }),
              fromName: biggest.fromName,
              toName: biggest.toName,
              amount: format.money(biggest.amount),
            }
          : null
        : !flipsLeaderboard && isOpenTab && nextPayer && topCreditor
          ? {
              label: t({
                comment:
                  "Wrapped slip header in running-tab mode: the largest open gap between debtor and creditor",
                message: "Largest open tab",
              }),
              fromName: nextPayer.name,
              toName: topCreditor.name,
              amount: format.money(openTabSlipAmount),
            }
          : null,
      flipsRanking: flipsLeaderboard,
      sticker: hasSettlements
        ? topSettler
          ? t({
              comment: "Wrapped sticker naming who settled the most debts",
              message: `Top settler: ${topSettlerName}`,
            })
          : null
        : isOpenTab && nextPayer
          ? t({
              comment:
                "Wrapped sticker naming who owes the most right now and should grab the next bill",
              message: `Next round: ${nextPayerName}`,
            })
          : null,
      empty: t`Every bill balanced out on its own — not a single transfer needed.`,
    },
    lines: hasSettlements
      ? [
          plural(settledCount, { one: "# debt settled", other: "# debts settled" }),
          `${settledTotal} ${paidBack}`,
          yourSettledSummary ?? "",
        ]
      : isOpenTab
        ? [
            balanceFlipCount > 0
              ? plural(balanceFlipCount, { one: "# balance flip", other: "# balance flips" })
              : "",
            `${openTabTotal} ${stillOnTab}`,
            yourSettledSummary ?? "",
            nextPayer ? t`Next round: ${nextPayerName}` : "",
          ]
        : [
            balanceFlipCount > 0
              ? plural(balanceFlipCount, { one: "# balance flip", other: "# balance flips" })
              : "",
            `${openTabTotal} ${owedAtEnd}`,
          ],
  });

  // 8b · Dedicated cross-group debt transfers slide (shown whenever a party moved debts between groups)
  let debtTransfersCard: WrappedShareCard | null = null;

  if (hasCrossGroupTransfers) {
    const outCount = settlements.crossGroupOutCount;
    const inCount = settlements.crossGroupInCount;

    const direction: "out" | "in" | "both" =
      outCount > 0 && inCount > 0 ? "both" : outCount > 0 ? "out" : "in";

    const biggestTransferMoney = biggestCrossGroup ? format.money(biggestCrossGroup.amount) : null;

    let transferSummary: string;

    if (outCount > 0 && inCount > 0) {
      const inCountStr = format.number(inCount);
      const outCountStr = format.number(outCount);

      transferSummary = t({
        comment:
          "Wrapped subtitle when a group had both outgoing and incoming cross-group debt transfers",
        message: `${inCountStr} brought in · ${outCountStr} moved out`,
      });
    } else if (outCount > 0) {
      transferSummary = t({
        comment: "Wrapped subtitle when debts were only transferred out to another group",
        message: "Carried over to another group",
      });
    } else {
      transferSummary = t({
        comment: "Wrapped subtitle when debts were only transferred in from another group",
        message: "Brought in from another group",
      });
    }

    debtTransfersCard = card("debtTransfers", {
      eyebrow: t({
        comment: "Wrapped slide eyebrow when debts were moved between groups instead of settled",
        message: "Debts moved",
      }),
      headline: t({
        comment:
          "Wrapped poster headline when debts were transferred between groups with no direct paybacks",
        message: "Moved to another tab",
      }),
      visual: {
        kind: "debtTransfers",
        stamp: plural(crossGroupCount, {
          one: "# group transfer ⇄",
          other: "# group transfers ⇄",
        }),
        amount: crossGroupTotal,
        amountLabel: movedBetweenGroups,
        summary: transferSummary,
        flow: {
          label:
            direction === "both"
              ? t({
                  comment: "Wrapped card header when debts moved both into and out of this group",
                  message: "Group-to-group flow",
                })
              : direction === "out"
                ? t({
                    comment: "Wrapped card header when debts were carried over to another group",
                    message: "Carried over",
                  })
                : t({
                    comment: "Wrapped card header when debts were brought in from another group",
                    message: "Brought in",
                  }),
          badge:
            crossGroupCount > 1 && biggestTransferMoney
              ? t({
                  comment: "Wrapped badge showing the largest single cross-group debt transfer",
                  message: `Max ${biggestTransferMoney}`,
                })
              : format.money(settlements.crossGroupTotalAmount),
          direction,
          thisGroupLabel: party.name,
          otherGroupLabel:
            crossGroupCount > 1
              ? t({
                  comment: "Wrapped transfer graphic label for other groups debts moved to or from",
                  message: "Other groups",
                })
              : t({
                  comment:
                    "Wrapped transfer graphic label for another group a debt moved to or from",
                  message: "Another group",
                }),
          inRow:
            inCount > 0
              ? {
                  label: t({
                    comment: "Wrapped row label for debts brought in from another group",
                    message: "Brought in",
                  }),
                  value: `${format.number(inCount)}× · ${format.moneyRounded(settlements.crossGroupInAmount)}`,
                }
              : null,
          outRow:
            outCount > 0
              ? {
                  label: t({
                    comment: "Wrapped row label for debts moved out to another group",
                    message: "Moved out",
                  }),
                  value: `${format.number(outCount)}× · ${format.moneyRounded(settlements.crossGroupOutAmount)}`,
                }
              : null,
          footer:
            direction !== "both" && crossGroupCount > 1 && biggestTransferMoney
              ? t({
                  comment: "Wrapped footer showing the largest single cross-group transfer amount",
                  message: `Largest transfer · ${biggestTransferMoney}`,
                })
              : null,
        },
        empty: t`No debts were moved between groups this year.`,
      },
      lines: [
        plural(crossGroupCount, { one: "# group transfer", other: "# group transfers" }),
        `${crossGroupTotal} ${movedBetweenGroups}`,
        transferSummary,
      ],
    });
  }

  // 10 · Podium (everyone who participated + final spending podium matching Stats & your position)
  const podiumEntries = podium.entries;
  const podiumSpenders = podiumEntries.filter((entry) => entry.totalPaid > 0);
  const yourPodium = podium.currentParticipant;
  const totalCrew = podium.totalParticipants;

  let yourPodiumPosition: string | null = null;

  if (yourPodium && totalCrew > 0) {
    const rankStr = format.number(yourPodium.rank);
    const totalStr = format.number(totalCrew);
    const yourPaidAmount = format.money(yourPodium.totalPaid);

    if (yourPodium.rank <= 3 && yourPodium.totalPaid > 0) {
      yourPodiumPosition = t({
        comment: "Wrapped podium ticket when the viewer finished in the top 3 spenders",
        message: `You made the podium · #${rankStr} of ${totalStr}`,
      });
    } else {
      yourPodiumPosition = t({
        comment: "Wrapped podium ticket when the viewer finished outside the top 3 spenders",
        message: `You finished #${rankStr} of ${totalStr} · ${yourPaidAmount}`,
      });
    }
  } else if (totalCrew > 0) {
    const zeroAmount = format.money(0);

    yourPodiumPosition = t({
      comment: "Wrapped podium ticket when the viewer joined zero bills during the year",
      message: `You sat this one out · ${zeroAmount}`,
    });
  }

  const podiumCard = card("podium", {
    eyebrow: t({
      comment: "Wrapped slide eyebrow for the year-end spending podium",
      message: "The full crew",
    }),
    headline:
      podiumSpenders.length > 0
        ? t({
            comment: "Wrapped poster headline above the year-end spending podium",
            message: `The ${year} podium`,
          })
        : t`Waiting on the first bill`,
    visual: {
      kind: "podium",
      topThree: podiumSpenders.slice(0, 3).map((entry, index) => ({
        rank: index === 0 ? 1 : index === 1 ? 2 : 3,
        participantId: entry.participantId,
        name: entry.name,
        amountLabel: format.money(entry.totalPaid),
        youTag: entry.participantId === currentParticipantId ? youTag : undefined,
      })),
      crowd: podiumEntries.map((entry) => ({
        participantId: entry.participantId,
        name: entry.name,
        rank: entry.rank,
        isYou: entry.participantId === currentParticipantId,
      })),
      crewLabel: plural(totalCrew, {
        one: "# person in the mix",
        other: "# people in the mix",
      }),
      yourPosition: yourPodiumPosition,
      empty: t`Once people split bills this year, everyone takes the stage here.`,
    },
    lines: [
      ...podiumSpenders
        .slice(0, 3)
        .map((entry) => `#${entry.rank} ${entry.name} (${format.money(entry.totalPaid)})`),
      yourPodiumPosition ?? "",
    ],
  });

  // 11 · Summary
  const chronotypeLabel =
    chronotype.persona === "night-owl"
      ? t`Night owl 🦉`
      : chronotype.persona === "early-bird"
        ? t`Early bird 🐦`
        : t`Balanced ⏱️`;

  const yourShareRounded = format.moneyRounded(summary.yourShareTotal);

  const summaryCard = card("summary", {
    eyebrow: t({ comment: "Wrapped summary eyebrow", message: `Your ${year} Wrapped` }),
    headline: t({ comment: "Wrapped summary headline", message: `That's a wrap on ${year}` }),
    visual: {
      kind: "summary",
      title: t({
        comment: "Header of the Wrapped summary receipt; trizum is the app name",
        message: `★ trizum ${year} Wrapped ★`,
      }),
      partyName,
      rows: [
        { label: t`Top partner`, value: topPartner?.name ?? "—" },
        {
          label: t`Group banker`,
          value: topPayer ? `${topPayerName} (${format.number(topPayerTimes)}×)` : "—",
        },
        { label: t`Busiest day`, value: peakDay ? peakDayName : "—" },
        {
          label: t({ comment: "Wrapped receipt row: the user's chronotype", message: "Vibe" }),
          value: chronotypeLabel,
        },
        hasSettlements
          ? { label: t`Debts settled`, value: format.number(settledCount) }
          : {
              label: t({
                comment:
                  "Wrapped receipt row when no debts were settled: total still riding on the open tab",
                message: "Open tab",
              }),
              value: openTabTotal,
            },
        {
          label: t({
            comment: "Wrapped summary receipt row: the viewer's total share across the year",
            message: "Your share",
          }),
          value: yourShareRounded,
        },
      ],
      total: { label: t`Total spent`, value: totalRounded },
      stamp: hasOpenBalance
        ? t({
            comment:
              "Rubber stamp on the Wrapped summary receipt when an open balance still remains",
            message: `Tab open · ${year}`,
          })
        : hasSettlements
          ? t({
              comment: "Rubber stamp on the Wrapped summary receipt",
              message: `${year} settled ✓`,
            })
          : t({
              comment:
                "Rubber stamp on the Wrapped summary receipt when balances naturally ended at zero",
              message: `${year} even ✓`,
            }),
      sticker: {
        value: expenseCount,
        label: plural(summary.expenseCount, { one: "bill", other: "bills" }),
      },
      footer: t({
        comment: "Footer line of the Wrapped summary receipt; trizum.app is the website",
        message: "Paid in good times · trizum.app",
      }),
    },
    lines: [
      `${bills} · ${totalSpent}`,
      topPartner ? t`Top partner: ${topPartnerName}` : "",
      t`Vibe: ${chronotypeLabel}`,
    ],
  });

  const { countdown } = wrapped;
  const nextYear = year + 1;
  const countdownParts = getWrappedCountdownParts(countdown.yearEndsAtMs, countdown.capturedAtMs);
  const dayOfYearCount = format.number(countdown.dayOfYear);
  const totalDaysCount = format.number(countdown.totalDaysInYear);
  const elapsedPercentLabel = format.percent(countdown.yearElapsedPercent);
  const countdownDays = format.number(countdownParts.days);
  const countdownHours = format.number(countdownParts.hours);

  const countdownCard = countdown.isYearInProgress
    ? card("countdown", {
        eyebrow: t({
          comment: "Wrapped countdown slide eyebrow pointing to the upcoming year",
          message: `Until ${nextYear}`,
        }),
        headline: t({
          comment: "Wrapped countdown headline shown before the year ends",
          message: `${year} isn't over yet`,
        }),
        visual: {
          kind: "countdown",
          yearEndsAtMs: countdown.yearEndsAtMs,
          capturedAtMs: countdown.capturedAtMs,
          dayOfYearLabel: t({
            comment:
              "Wrapped countdown progress label showing current day out of total days in the year",
            message: `Day ${dayOfYearCount} of ${totalDaysCount}`,
          }),
          elapsedPercent: countdown.yearElapsedPercent,
          elapsedPercentLabel,
          unitLabels: {
            days: t({ comment: "Short uppercase countdown unit label for days", message: "Days" }),
            hours: t({ comment: "Short uppercase countdown unit label for hours", message: "Hrs" }),
            minutes: t({
              comment: "Short uppercase countdown unit label for minutes",
              message: "Min",
            }),
            seconds: t({
              comment: "Short uppercase countdown unit label for seconds",
              message: "Sec",
            }),
          },
          ticketTitle: t({
            comment:
              "Wrapped countdown ticket primary line explaining Wrapped stays live until Dec 31",
            message: "Every bill before Dec 31 still counts",
          }),
          ticketSubtitle: t({
            comment: "Wrapped countdown ticket subline inviting users back after the year ends",
            message: "Replay in January for the final cut",
          }),
          completeTitle: t({
            comment:
              "Wrapped countdown ticket headline shown if the clock hits midnight on New Year's Eve",
            message: `Happy ${nextYear}!`,
          }),
          completeSubtitle: t({
            comment: "Wrapped countdown ticket subline shown once the year closes at midnight",
            message: `${year} is officially in the books`,
          }),
        },
        lines: [
          t({
            comment: "Plain-text share line for the Wrapped countdown slide",
            message: `${countdownDays}d ${countdownHours}h left in ${year}`,
          }),
          t({
            comment: "Plain-text share subline for the Wrapped countdown slide",
            message: "Every bill before Dec 31 still counts.",
          }),
        ],
      })
    : null;

  const activeCards: WrappedShareCard[] = [
    cover,
    amountsCard,
    monthsPaidCard,
    monthsOwedCard,
    groupMonthsCard,
    yearCalendarCard,
    partnersCard,
    bankerCard,
    weekdaysCard,
    chronotypeCard,
    balancesCard,
    ...(hasSettlements || !hasCrossGroupTransfers ? [settledCard] : []),
    ...(debtTransfersCard ? [debtTransfersCard] : []),
    podiumCard,
    ...(countdownCard ? [countdownCard] : []),
    summaryCard,
  ];

  return activeCards.map((item, slideIndex) => ({ ...item, slideIndex }));
}

/**
 * Re-snapshots a Countdown share card at `nowMs` (typically when Share is pressed) so both the
 * exported PNG tiles and the plain-text share caption match the live wall clock at export time.
 */
export function refreshWrappedCountdownCard(
  card: WrappedShareCard,
  format: WrappedFormatters,
  nowMs: number = Date.now(),
): WrappedShareCard {
  if (card.visual.kind !== "countdown") return card;

  const year = card.year;
  const yearStartMs = new Date(year, 0, 1).getTime();
  const yearEndsAtMs = card.visual.yearEndsAtMs;

  const totalDaysInYear = Math.round(
    (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / (24 * 60 * 60 * 1000),
  );

  const nowDate = new Date(nowMs);
  const todayUtc = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const rawDayOfYear = Math.floor((todayUtc - Date.UTC(year, 0, 1)) / (24 * 60 * 60 * 1000)) + 1;
  const dayOfYear = Math.min(totalDaysInYear, Math.max(1, rawDayOfYear));

  const elapsedRatio = Math.min(
    1,
    Math.max(0, (nowMs - yearStartMs) / Math.max(1, yearEndsAtMs - yearStartMs)),
  );

  const elapsedPercent = Math.round(elapsedRatio * 100);
  const parts = getWrappedCountdownParts(yearEndsAtMs, nowMs);
  const dayOfYearCount = format.number(dayOfYear);
  const totalDaysCount = format.number(totalDaysInYear);
  const countdownDays = format.number(parts.days);
  const countdownHours = format.number(parts.hours);

  const headline = parts.isComplete ? card.visual.completeTitle : card.headline;

  const lines = parts.isComplete
    ? [card.visual.completeSubtitle]
    : [
        t({
          comment: "Plain-text share line for the Wrapped countdown slide",
          message: `${countdownDays}d ${countdownHours}h left in ${year}`,
        }),
        t({
          comment: "Plain-text share subline for the Wrapped countdown slide",
          message: "Every bill before Dec 31 still counts.",
        }),
      ];

  return {
    ...card,
    headline,
    visual: {
      ...card.visual,
      capturedAtMs: nowMs,
      dayOfYearLabel: t({
        comment:
          "Wrapped countdown progress label showing current day out of total days in the year",
        message: `Day ${dayOfYearCount} of ${totalDaysCount}`,
      }),
      elapsedPercent,
      elapsedPercentLabel: format.percent(elapsedPercent),
    },
    shareText: [headline, ...lines, `${card.partyLabel} · ${card.brand}`]
      .filter(Boolean)
      .join("\n"),
  };
}
