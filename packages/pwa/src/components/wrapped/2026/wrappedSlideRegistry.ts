import type { ComponentType } from "react";
import type { WrappedSlideId } from "./wrappedTheme.ts";
import {
  AmountsSlide,
  BalancesSlide,
  BankerSlide,
  ChronotypeSlide,
  CountdownSlide,
  CoverSlide,
  DebtTransfersSlide,
  GroupMonthsSlide,
  PartnersSlide,
  PodiumSlide,
  SettledSlide,
  SummarySlide,
  UserMonthsSlide,
  WeekdaysSlide,
  YearCalendarSlide,
  type WrappedSlideProps,
} from "./WrappedSlides.tsx";

export const WRAPPED_SLIDE_COMPONENTS: Record<WrappedSlideId, ComponentType<WrappedSlideProps>> = {
  cover: CoverSlide,
  amounts: AmountsSlide,
  monthsPaid: UserMonthsSlide,
  monthsOwed: UserMonthsSlide,
  groupMonths: GroupMonthsSlide,
  yearCalendar: YearCalendarSlide,
  partners: PartnersSlide,
  banker: BankerSlide,
  weekdays: WeekdaysSlide,
  chronotype: ChronotypeSlide,
  balances: BalancesSlide,
  settled: SettledSlide,
  debtTransfers: DebtTransfersSlide,
  podium: PodiumSlide,
  countdown: CountdownSlide,
  summary: SummarySlide,
};
