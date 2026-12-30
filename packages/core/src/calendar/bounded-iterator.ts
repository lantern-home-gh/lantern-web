// bounded-iterator.ts: walks a recurrence rule with ical.js, with an end to ical.js's own search for the next day.

import ICAL from "ical.js";

/**
 * A bound on ical.js's own search in one walk: the days, months, and years it moves through and the times it tries,
 * over 130 years of a daily rule.
 *
 * SECURITY: a rule can name a day that never comes, such as 30 February, and ical.js looks for it for ever inside one
 * `next()` call or its constructor, holding the process's only thread. Rules come from outside (a subscribed calendar,
 * an emailed invite, a linked household), so one would stop the server for the whole household (#2112). A bound on what
 * `next()` returns never gets a turn there, and a bound on the year isn't enough, since some rules go round the same
 * year for ever.
 */
export const MAX_SEARCH_STEPS = 100_000;

/**
 * What a year costs against the bound: a yearly rule works out the year's days again for each one. Low enough that a
 * yearly event from 1604 still shows, which is where Apple puts a birthday whose year isn't known.
 */
const YEAR_STEPS = 20;

/** What each BYDAY entry costs a rule that lists its weekdays across a whole year. */
const YEAR_WEEKDAY_STEPS = 5;

/**
 * What each BYDAY entry costs as one day is compared with it: a fraction, as several are compared in a step's time.
 * "The last weekday of the month" (five entries and a BYSETPOS) still gets over a hundred years.
 */
const WEEKDAY_STEPS = 1 / 8;

/** Thrown inside ical.js once a walk has taken `MAX_SEARCH_STEPS`; never leaves this file. */
class SearchEnded extends Error {}

/**
 * ical.js's iterator, its steps counted.
 *
 * NOTE: which methods to count comes from how ical.js 2.2.1 searches: every loop in it without an end of its own goes
 * through the first four, and the two for weekdays count what makes one year or month far dearer than another (a long
 * BYDAY with a BYSETPOS that never matches took 12 seconds without them). Check it again when ical.js is upgraded; `bounded-iterator.test.ts` guards it.
 */
class BoundedIterator extends ICAL.RecurIterator {
  // NOTE: `declare`, since ical.js searches in its constructor, before a field given a value here would be set.
  declare private steps?: number;

  override increment_monthday(days: number): void {
    // Counted before the move, so a huge INTERVAL stops here rather than in ical.js's day-by-day loop.
    this.count(days);
    super.increment_monthday(days);
  }

  override increment_month(): void {
    this.count(1);
    super.increment_month();
  }

  override increment_year(years: number): void {
    this.count(YEAR_STEPS);
    super.increment_year(years);
  }

  override check_contracting_rules(): boolean {
    this.count(1);
    return super.check_contracting_rules();
  }

  override expand_by_day(year: number): number[] {
    this.count(this.weekdays() * YEAR_WEEKDAY_STEPS);
    return super.expand_by_day(year);
  }

  override is_day_in_byday(day: ICAL.Time): 0 | 1 {
    this.count(this.weekdays() * WEEKDAY_STEPS);
    return super.is_day_in_byday(day);
  }

  /**
   * How long the rule's BYDAY is.
   *
   * @returns Its entries, zero without one.
   */
  private weekdays(): number {
    return this.rule.parts.BYDAY?.length ?? 0;
  }

  /**
   * Counts steps against the bound.
   *
   * @param steps - How many.
   * @throws SearchEnded past the bound.
   */
  private count(steps: number): void {
    this.steps = (this.steps ?? 0) + steps;
    if (this.steps > MAX_SEARCH_STEPS) throw new SearchEnded();
  }
}

/**
 * Starts a rule's walk.
 *
 * @param rule - The rule.
 * @param dtstart - Where it starts, on the wall clock.
 * @returns The iterator, to read with `nextTime`, or `null` when no first occurrence was found within the bound.
 * @throws Error from ical.js for rule parts that don't go together.
 */
export function iteratorOf(rule: ICAL.Recur, dtstart: ICAL.Time): ICAL.RecurIterator | null {
  try {
    return new BoundedIterator({ rule, dtstart });
  } catch (error) {
    if (error instanceof SearchEnded) return null;
    throw error;
  }
}

/**
 * The next occurrence from an iterator.
 *
 * @param iterator - The iterator, from `iteratorOf`.
 * @returns The next wall-clock time, or `null` when the rule is exhausted, or when its next day wasn't found within the
 *   bound, which ends the series.
 * @throws Error from ical.js for rule parts it can't walk.
 */
export function nextTime(iterator: ICAL.RecurIterator): ICAL.Time | null {
  try {
    // NOTE: the typings say `next()` always returns a Time; at the end of the rule it returns null.
    const next: unknown = iterator.next();
    return next instanceof ICAL.Time ? next : null;
  } catch (error) {
    if (error instanceof SearchEnded) return null;
    throw error;
  }
}
