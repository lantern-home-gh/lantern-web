// scopes.ts: the pure parts of editing part of a series: ordering occurrence keys, cutting a rule short before a split,
// and the rule the series after the split keeps. The database work is in events.ts.

import { Temporal } from "@app/shared";
import { parseOriginalStart } from "./keys";
import type { OriginalStart } from "./types";

/**
 * Orders two occurrence keys of one series.
 *
 * @param a - A key.
 * @param b - Another.
 * @param allDay - Whether the series is all-day (keys are dates) or timed (keys are UTC instants).
 * @returns Negative, zero, or positive, as `compare` functions do; unreadable keys fall back to text order.
 */
export function compareKeys(a: OriginalStart, b: OriginalStart, allDay: boolean): number {
  const left = parseOriginalStart(a, allDay);
  const right = parseOriginalStart(b, allDay);
  if (left === null || right === null) return a < b ? -1 : a > b ? 1 : 0;
  return allDay
    ? Temporal.PlainDate.compare(left as Temporal.PlainDate, right as Temporal.PlainDate)
    : Temporal.Instant.compare(left as Temporal.Instant, right as Temporal.Instant);
}

/**
 * The UNTIL that ends a series just before an occurrence: one second before it for a timed series (UNTIL is
 * compared as an instant), the day before for an all-day one.
 *
 * @param instance - The occurrence's key.
 * @param allDay - Whether the series is all-day.
 * @returns The UNTIL value in RFC 5545 form (`20310406T075959Z` or `20310406`).
 * @throws RangeError for a key that isn't one.
 */
export function untilBefore(instance: OriginalStart, allDay: boolean): string {
  if (allDay) {
    return Temporal.PlainDate.from(instance).subtract({ days: 1 }).toString().replaceAll("-", "");
  }
  const z = Temporal.Instant.from(instance).subtract({ seconds: 1 }).toZonedDateTimeISO("UTC");
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(z.year, 4)}${pad(z.month)}${pad(z.day)}T${pad(z.hour)}${pad(z.minute)}${pad(z.second)}Z`;
}

/**
 * The rule of a series cut short before an occurrence: UNTIL replaces any COUNT or earlier UNTIL.
 *
 * @param rrule - The series' rule.
 * @param instance - The first occurrence that leaves the series.
 * @param allDay - Whether the series is all-day.
 * @returns The rule text.
 */
export function ruleEndingBefore(rrule: string, instance: OriginalStart, allDay: boolean): string {
  const parts = partsOf(rrule);
  parts.delete("COUNT");
  parts.set("UNTIL", untilBefore(instance, allDay));
  return joinParts(parts);
}

/**
 * The rule the new series after a split keeps: the same one, with a COUNT reduced by the occurrences that stay in
 * the old series (COUNT counts the rule's occurrences, EXDATEs included). An UNTIL stays as it was.
 *
 * The count is asked for only when the rule has a COUNT: counting walks the series from DTSTART, which for an old
 * series without one is thousands of steps inside the write's transaction for a number nothing uses.
 *
 * @param rrule - The old series' rule.
 * @param occurrencesBefore - Counts the occurrences the rule yields before the split; called only for a COUNT.
 * @returns The rule text.
 */
export function ruleAfterSplit(rrule: string, occurrencesBefore: () => number): string {
  const parts = partsOf(rrule);
  const count = parts.get("COUNT");
  if (count !== undefined) {
    parts.set("COUNT", String(Math.max(1, Number(count) - occurrencesBefore())));
  }
  return joinParts(parts);
}

/**
 * The rule the new series after a split takes when the change gives it a rule of its own. A COUNT equal to the old
 * rule's is the old one carried over, as the editor does when it rebuilds a changed repeat (its `rruleOf` keeps how
 * the stored rule ends), so it still counts the whole series and is reduced by the occurrences that stay in the old
 * one, as for an unchanged rule: a ten-lesson series whose days change at lesson six would otherwise have fifteen. Any
 * other COUNT, or none, is the client's own and stays as sent.
 *
 * @param oldRule - The old series' rule.
 * @param newRule - The rule the change sends.
 * @param occurrencesBefore - Counts the occurrences the old rule yields before the split; called only when the COUNT
 *   is carried over, since counting walks the series from its start (#1336).
 * @returns The rule text.
 */
export function changedRuleAfterSplit(
  oldRule: string,
  newRule: string,
  occurrencesBefore: () => number,
): string {
  const count = partsOf(newRule).get("COUNT");
  return count !== undefined && count === partsOf(oldRule).get("COUNT")
    ? ruleAfterSplit(newRule, occurrencesBefore)
    : newRule;
}

/**
 * The rule's parts, in order.
 *
 * @param rrule - `FREQ=WEEKLY;BYDAY=MO` and the like.
 * @returns Name to value, names upper-cased.
 */
function partsOf(rrule: string): Map<string, string> {
  const parts = new Map<string, string>();
  for (const part of rrule.split(";")) {
    const [name, ...rest] = part.split("=");
    if (name !== undefined && name !== "") parts.set(name.toUpperCase(), rest.join("="));
  }
  return parts;
}

/**
 * The parts back as rule text.
 *
 * @param parts - Name to value.
 * @returns The rule text.
 */
function joinParts(parts: ReadonlyMap<string, string>): string {
  return [...parts].map(([name, value]) => `${name}=${value}`).join(";");
}
