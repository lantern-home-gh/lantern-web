// schedule-form.ts: a chore's schedule as the editor's picker holds it, written as an RRULE in the subset the server's
// engine reads, and read back from one for editing.

// The engine (packages/core/src/chores/schedule.ts) is the authority: it refuses anything outside the subset, and this
// module writes nothing else. A rule the picker doesn't offer, such as one with an end date set through the API, reads
// back as null, and the editor keeps it until another schedule is picked.

import type { Temporal } from "../temporal";

/** The schedules the picker offers, in its order (CHR-1). */
export const SCHEDULE_KINDS = [
  "once",
  "daily",
  "weekdays",
  "weekly",
  "monthly_day",
  "monthly_weekday",
] as const;

export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

/** The most days, weeks, or months between occurrences, as the engine allows. */
export const MAX_EVERY = 99;

/** The rule's weekday codes, Monday first, as Temporal numbers weekdays from 1. */
const CODES: readonly string[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/**
 * A schedule as the picker holds it. Weekdays are Temporal's (Monday is 1); `day` is 1 to 31 or -1 for the last day of
 * the month; `nth` is 1 to 4 or -1 for the last.
 */
export type ScheduleForm =
  | { readonly kind: "once" }
  | { readonly kind: "daily"; readonly every: number }
  | { readonly kind: "weekdays" }
  | { readonly kind: "weekly"; readonly every: number; readonly days: readonly number[] }
  | { readonly kind: "monthly_day"; readonly every: number; readonly day: number }
  | {
      readonly kind: "monthly_weekday";
      readonly every: number;
      readonly nth: number;
      readonly weekday: number;
    };

/**
 * The RRULE for a schedule.
 *
 * @param form - The schedule.
 * @returns The rule without DTSTART, or null for a chore done once. A weekly schedule with no days names none, and so
 *   falls on its first day's weekday, as the engine reads it.
 */
export function scheduleToRule(form: ScheduleForm): string | null {
  const every = (count: number) => (count === 1 ? "" : `;INTERVAL=${String(count)}`);
  switch (form.kind) {
    case "once":
      return null;
    case "daily":
      return `FREQ=DAILY${every(form.every)}`;
    case "weekdays":
      return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
    case "weekly": {
      const days = [...new Set(form.days)].sort((a, b) => a - b).map((day) => CODES[day - 1]);
      return `FREQ=WEEKLY${every(form.every)}${days.length === 0 ? "" : `;BYDAY=${days.join(",")}`}`;
    }
    case "monthly_day":
      return `FREQ=MONTHLY${every(form.every)};BYMONTHDAY=${String(form.day)}`;
    case "monthly_weekday":
      return `FREQ=MONTHLY${every(form.every)};BYDAY=${String(form.nth)}${CODES[form.weekday - 1] ?? ""}`;
  }
}

/**
 * The schedule a stored rule shows as.
 *
 * @param rrule - The rule; null for a chore done once.
 * @param startsOn - The chore's first day: a weekly rule naming no days falls on its weekday, and a monthly one naming
 *   no day on its day of the month.
 * @returns The schedule, or null for a rule the picker doesn't offer: an end date, or parts it never writes.
 */
export function scheduleFromRule(
  rrule: string | null,
  startsOn: Temporal.PlainDate,
): ScheduleForm | null {
  if (rrule === null) return { kind: "once" };
  const parts = new Map<string, string>();
  for (const part of rrule.toUpperCase().split(";")) {
    const [key = "", value, ...rest] = part.split("=").map((piece) => piece.trim());
    if (value === undefined || rest.length > 0 || parts.has(key)) return null;
    parts.set(key, value);
  }
  if ([...parts.keys()].some((key) => !["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY"].includes(key))) {
    return null;
  }
  const every = parts.has("INTERVAL") ? Number(parts.get("INTERVAL")) : 1;
  if (!Number.isInteger(every) || every < 1 || every > MAX_EVERY) return null;
  const byDay = parts.get("BYDAY");
  const byMonthDay = parts.get("BYMONTHDAY");
  switch (parts.get("FREQ")) {
    case "DAILY":
      return byDay === undefined && byMonthDay === undefined ? { kind: "daily", every } : null;
    case "WEEKLY": {
      if (byMonthDay !== undefined) return null;
      const days =
        byDay === undefined
          ? [startsOn.dayOfWeek]
          : byDay.split(",").map((code) => CODES.indexOf(code) + 1);
      if (days.includes(0)) return null;
      const sorted = [...new Set(days)].sort((a, b) => a - b);
      return every === 1 && sorted.join() === "1,2,3,4,5"
        ? { kind: "weekdays" }
        : { kind: "weekly", every, days: sorted };
    }
    case "MONTHLY": {
      if (byDay !== undefined) {
        const match =
          byMonthDay === undefined ? /^(-1|[1-4])(MO|TU|WE|TH|FR|SA|SU)$/.exec(byDay) : null;
        if (match === null) return null;
        return {
          kind: "monthly_weekday",
          every,
          nth: Number(match[1]),
          weekday: CODES.indexOf(match[2] ?? "") + 1,
        };
      }
      const day = byMonthDay === undefined ? startsOn.day : Number(byMonthDay);
      return Number.isInteger(day) && (day === -1 || (day >= 1 && day <= 31))
        ? { kind: "monthly_day", every, day }
        : null;
    }
    default:
      return null;
  }
}

/**
 * A schedule of a kind, filled in from the chore's first day: weekly on its weekday; monthly on its day of the month,
 * or the last day past the 28th, which not every month has; or on its weekday's place in the month, the last past the
 * fourth. How often carries over from the schedule before.
 *
 * @param kind - The kind picked.
 * @param startsOn - The chore's first day.
 * @param current - The schedule before, if any.
 * @returns The schedule.
 */
export function scheduleOfKind(
  kind: ScheduleKind,
  startsOn: Temporal.PlainDate,
  current?: ScheduleForm,
): ScheduleForm {
  const every = current !== undefined && "every" in current ? current.every : 1;
  switch (kind) {
    case "once":
    case "weekdays":
      return { kind };
    case "daily":
      return { kind, every };
    case "weekly":
      return { kind, every, days: [startsOn.dayOfWeek] };
    case "monthly_day":
      return { kind, every, day: startsOn.day > 28 ? -1 : startsOn.day };
    case "monthly_weekday": {
      const nth = Math.ceil(startsOn.day / 7);
      return { kind, every, nth: nth > 4 ? -1 : nth, weekday: startsOn.dayOfWeek };
    }
  }
}
