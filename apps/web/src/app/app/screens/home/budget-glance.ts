// budget-glance.ts: the This month card's own reading of the budget, pure: when the adult last entered something, the
// categories over budget in a short line, and this month's spending against the plan's pace, with the chart's summary.

// DASH-3, #1821 (docs/decisions/1821-budget-card.md); the short line over budget, #2094
// (docs/decisions/2094-budget-card-parts.md).

import type { BudgetLastEntry, Temporal } from "@app/shared";

/** The card's height, in rows, from which it draws the pace chart on Home's grid. */
export const PACE_FROM_ROWS = 4;

/** The least height the chart is drawn at on the grid, in rem; less room than this and it's left out. */
export const PACE_MIN_REM = 5;

/** The chart's height where the card stacks (a phone, a display in portrait), with no box to fill, in rem. */
export const PACE_STACKED_REM = 8;

/**
 * The last entry as the card says it: the server's, unless a transaction the adult added is still waiting to be sent,
 * which they entered just now.
 *
 * @param server - `lastEntry` on the adult's own budget: null for none yet, undefined while unknown.
 * @param waiting - The payees of the adult's own adds still waiting, in queue order (null for an add without one).
 * @param now - The time now.
 * @returns The last entry, null for none, or undefined while unknown.
 */
export function lastEntryOf(
  server: BudgetLastEntry | null | undefined,
  waiting: readonly (string | null)[],
  now: Temporal.Instant,
): BudgetLastEntry | null | undefined {
  if (waiting.length > 0) return { enteredAt: now, payee: waiting.at(-1) ?? null };
  return server;
}

/**
 * When the last entry was, in the locale's words for days: "today", "yesterday", "3 days ago", counted on the
 * household's clock, so one entered late last night is yesterday's however few hours ago.
 *
 * @param enteredAt - When it was entered.
 * @param today - Today, on the household's clock.
 * @param timeZone - The household's zone.
 * @param locale - The household's locale.
 * @returns The words.
 */
export function enteredWhen(
  enteredAt: Temporal.Instant,
  today: Temporal.PlainDate,
  timeZone: string,
  locale: string,
): string {
  const day = enteredAt.toZonedDateTimeISO(timeZone).toPlainDate();
  // A clock a little ahead of the server's can't make an entry tomorrow's.
  const days = Math.max(0, day.until(today, { largestUnit: "day" }).days);
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");
}

/** How many categories over budget the card names before it counts the rest (#2094). */
export const OVER_NAMED = 2;

/**
 * The categories over budget as the card lists them, so the line stays short: every one while there are at most three,
 * else the two furthest over and how many more. Never "and 1 more", which takes as much room as the name would.
 *
 * @param names - The categories over budget, the furthest over first.
 * @param more - Words for how many more: "5 more".
 * @param locale - The household's locale, for the list's commas and "and".
 * @returns The list: "Shopping, Travel, and 5 more".
 */
export function overNames(
  names: readonly string[],
  more: (count: number) => string,
  locale: string,
): string {
  const shown =
    names.length <= OVER_NAMED + 1
      ? names
      : [...names.slice(0, OVER_NAMED), more(names.length - OVER_NAMED)];
  return new Intl.ListFormat(locale).format(shown);
}

/** One day on the chart: the running total spent by its end (null after today) and the plan's pace by then. */
export interface PacePoint {
  /** The day of the month; 0 is the month's start, where both lines begin at zero. */
  readonly day: number;
  readonly spent: number | null;
  /** Null without a plan, when there's no pace to draw. */
  readonly plan: number | null;
}

/** This month's spending against the plan's pace. */
export interface Pace {
  readonly points: readonly PacePoint[];
  /** Spent by the end of today, in minor units. */
  readonly spent: number;
  /** The month's planned spending, in minor units. */
  readonly planned: number;
  /** The share of the month gone by the end of today, 0 to 1. */
  readonly monthGone: number;
}

/**
 * The pace chart's points: the adult's spending added up day by day to today, and a straight line from zero at the
 * month's start to the month's planned spending at its last day's end.
 *
 * Spending is each transaction's share in the adult's own budget under a category the chart draws (a refund takes off);
 * one dated after today joins the line on its day, so it isn't counted yet.
 *
 * @param shares - The month's transactions as the adult's budget holds them: each one's day, category, and share.
 * @param drawn - The spending categories the chart draws: not income, and not left out of the charts (#1820).
 * @param planned - The month's planned spending in those categories, in minor units.
 * @param today - Today, a day of the month shown.
 * @returns The points from day 0 to the month's last, and the figures the summary gives.
 */
export function paceLine(
  shares: readonly {
    readonly date: Temporal.PlainDate;
    readonly categoryId: string;
    readonly amount: number;
  }[],
  drawn: ReadonlySet<string>,
  planned: number,
  today: Temporal.PlainDate,
): Pace {
  const days = today.daysInMonth;
  const byDay = new Array<number>(days + 1).fill(0);
  for (const share of shares) {
    if (drawn.has(share.categoryId)) {
      byDay[share.date.day] = (byDay[share.date.day] ?? 0) + share.amount;
    }
  }
  const points: PacePoint[] = [];
  let spent = 0;
  for (let day = 0; day <= days; day += 1) {
    if (day <= today.day) spent += byDay[day] ?? 0;
    points.push({
      day,
      spent: day <= today.day ? spent : null,
      plan: planned > 0 ? Math.round((planned * day) / days) : null,
    });
  }
  return { points, spent, planned, monthGone: today.day / days };
}

/** The summary's messages: `app.home.budget.paceSummary` and `paceNoPlan`. */
export type PaceWords = (
  key: "paceSummary" | "paceNoPlan",
  values: { spent: string; planned: string; percent: number; gone: number },
) => string;

/**
 * What the pace chart shows, in words, for screen readers: "Spent £1,240 of £2,000 planned, 62%, with 48% of the month
 * gone", or without a plan, what was spent and how much of the month is gone.
 *
 * @param pace - The pace.
 * @param money - Writes an amount in minor units.
 * @param words - The messages.
 * @returns The summary.
 */
export function paceSummary(
  pace: Pace,
  money: (minor: number) => string,
  words: PaceWords,
): string {
  const values = {
    spent: money(pace.spent),
    planned: money(pace.planned),
    percent: pace.planned > 0 ? Math.round((pace.spent * 100) / pace.planned) : 0,
    gone: Math.round(pace.monthGone * 100),
  };
  return words(pace.planned > 0 ? "paceSummary" : "paceNoPlan", values);
}
