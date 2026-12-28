// form.ts: the event editor's state and the functions around it, pure but for the fetch `openEventForm` is given.

// What the fields hold, how an occurrence fills them, what makes them invalid, the simple repeat choices and the RRULE
// text behind them, how the weekday toggles follow the start date, and the bodies sent to /api/v1/events. An update
// sends only the fields the person changed: the server reads a changed time or rule as clearing a series' exceptions,
// the form shows a rule only in part, and a changed occurrence's text and members are its own, not the series'.

import {
  Temporal,
  type CalendarEvent,
  type EventUpdateBody,
  type EventWhen,
  type EventWhenBody,
  type NewEventBody,
  type Occurrence,
} from "@app/shared";

/** The repeat choices the editor offers; a rule with more in it shows as its frequency (see `repeatFrom`). */
export const REPEATS = ["none", "daily", "weekly", "monthly", "yearly"] as const;
export type Repeat = (typeof REPEATS)[number];

/** RFC 5545 weekday codes, Monday first, matching Temporal's `dayOfWeek` 1 to 7. */
export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** What the fields hold: dates and times as the inputs give them, `YYYY-MM-DD` and `HH:MM`. */
export interface EventForm {
  readonly title: string;
  readonly allDay: boolean;
  readonly startDate: string;
  readonly startTime: string;
  readonly endDate: string;
  readonly endTime: string;
  readonly location: string;
  readonly description: string;
  readonly memberIds: readonly string[];
  /** True once the person touched the member picker; otherwise the calendar's defaults apply (CAL-2). */
  readonly membersManual: boolean;
  readonly repeat: Repeat;
  /** For weekly repeats: the days, Monday first. */
  readonly weekdays: readonly Weekday[];
  readonly calendarId: string | null;
}

/** What the editor opened with, so that an update sends only what the person changed (see `toEventUpdateBody`). */
export interface OpenedEvent {
  /** The fields as they were filled from the event. */
  readonly form: EventForm;
  /** The stored rule, which the form shows only in part. */
  readonly rrule: string | null;
}

/** What's wrong with the form, by field; the values are message keys under `editor.errors`. */
export interface EventFormErrors {
  title?: "title";
  end?: "before_start" | "invalid";
  weekdays?: "weekdays";
}

/**
 * An empty form for a new event: an hour from the next full hour, on the given day.
 *
 * @param day - The day the event goes on.
 * @param now - The current time in the household zone, for the default hour.
 * @returns The form.
 */
export function emptyEventForm(day: Temporal.PlainDate, now: Temporal.ZonedDateTime): EventForm {
  const start = now.round({ smallestUnit: "hour", roundingMode: "ceil" }).toPlainTime();
  const end = start.add({ hours: 1 });
  // An event starting at 23:00 ends the next day.
  const endDay = Temporal.PlainTime.compare(end, start) < 0 ? day.add({ days: 1 }) : day;
  return {
    title: "",
    allDay: false,
    startDate: day.toString(),
    startTime: timeText(start),
    endDate: endDay.toString(),
    endTime: timeText(end),
    location: "",
    description: "",
    memberIds: [],
    membersManual: false,
    repeat: "none",
    weekdays: [WEEKDAYS[(day.dayOfWeek - 1) % 7] ?? "MO"],
    calendarId: null,
  };
}

/**
 * The weekday of a date field's value.
 *
 * @param date - `YYYY-MM-DD`, or whatever the input holds while it's being typed in.
 * @returns The weekday code, or none for a value that isn't a date.
 */
export function weekdayOf(date: string): Weekday | null {
  try {
    return WEEKDAYS[Temporal.PlainDate.from(date).dayOfWeek - 1] ?? null;
  } catch {
    return null;
  }
}

/**
 * The form with another repeat choice. Every week chosen with no day pressed presses the start date's weekday, as an
 * event made weekly from a single one, or from another frequency, has none: it would otherwise refuse to save.
 *
 * @param form - The fields.
 * @param repeat - The choice.
 * @returns The new fields.
 */
export function withRepeat(form: EventForm, repeat: Repeat): EventForm {
  if (repeat !== "weekly" || form.weekdays.length > 0) return { ...form, repeat };
  const day = weekdayOf(form.startDate);
  return { ...form, repeat, weekdays: day === null ? [] : [day] };
}

/**
 * The form with another start date. Weekday toggles that hold only the old start's weekday, as a new event's do from
 * the day it was opened on and a weekly event's on one day do, move to the new start's: left behind, they'd save a
 * rule whose BYDAY leaves out DTSTART, and the engine (ical.js) never yields a DTSTART its BYDAY skips, so the event
 * would miss its own first day. Days chosen otherwise stay as they are; `startDayLeftOut` warns when they leave the
 * start out. For a series the move is the date's, not a new repeat: `daysFollowedDate` tells the two apart.
 *
 * @param form - The fields.
 * @param startDate - The new start date, `YYYY-MM-DD`, or blank while it's being typed.
 * @returns The new fields.
 */
export function withStartDate(form: EventForm, startDate: string): EventForm {
  const before = weekdayOf(form.startDate);
  const after = weekdayOf(startDate);
  const follows =
    before !== null && after !== null && form.weekdays.length === 1 && form.weekdays[0] === before;
  return { ...form, startDate, ...(follows ? { weekdays: [after] } : {}) };
}

/**
 * Whether the weekly days differ from the ones the editor opened with only because they followed the start date to
 * another weekday (`withStartDate`): an occurrence moved to another day rather than a repeat changed by hand. One
 * occurrence can move so without a new rule, and the whole series moves with its days (see `toEventUpdateBody`).
 *
 * @param form - The fields now.
 * @param opened - The fields the editor opened with.
 * @returns True when the days changed, and only by following the date.
 */
export function daysFollowedDate(form: EventForm, opened: EventForm): boolean {
  return (
    form.repeat === "weekly" &&
    !sameRepeat(form, opened) &&
    sameRepeat(form, withStartDate(opened, form.startDate))
  );
}

/**
 * The start date's weekday when a weekly repeat's days leave it out: a series starting on that date first happens on
 * the next day chosen, since the engine skips a DTSTART its BYDAY doesn't give.
 *
 * @param form - The fields.
 * @returns The weekday left out, or none.
 */
export function startDayLeftOut(form: EventForm): Weekday | null {
  if (form.repeat !== "weekly" || form.weekdays.length === 0) return null;
  const day = weekdayOf(form.startDate);
  return day === null || form.weekdays.includes(day) ? null : day;
}

/**
 * The form for an existing event, from the occurrence that was tapped and the event row behind it.
 *
 * @param occurrence - The occurrence.
 * @param event - The row behind it: the rule from the series master, and the members from the occurrence's own row,
 *   which for a changed occurrence of a series is its override rather than the master.
 * @param event.rrule - Its rule.
 * @param event.membersManual - Whether members were assigned by hand.
 * @param event.memberIds - The members assigned by hand.
 * @param timeZone - The household zone, for the wall-clock fields.
 * @returns The form.
 */
export function eventFormFrom(
  occurrence: Occurrence,
  event: {
    readonly rrule: string | null;
    readonly membersManual: boolean;
    readonly memberIds: readonly string[];
  },
  timeZone: string,
): EventForm {
  const { when } = occurrence;
  const repeat = repeatFrom(event.rrule);
  const base = {
    title: occurrence.title,
    location: occurrence.location ?? "",
    description: occurrence.description ?? "",
    memberIds: event.membersManual ? event.memberIds : occurrence.memberIds,
    membersManual: event.membersManual,
    repeat: repeat.repeat,
    weekdays:
      repeat.repeat === "weekly" && repeat.weekdays.length === 0
        ? ruleWeekday(occurrence)
        : repeat.weekdays,
    calendarId: occurrence.calendarId,
  };
  if (when.allDay) {
    return {
      ...base,
      allDay: true,
      startDate: when.startDate.toString(),
      startTime: "09:00",
      // The stored end is exclusive; the form shows the last day.
      endDate: when.endDate.subtract({ days: 1 }).toString(),
      endTime: "10:00",
    };
  }
  const start = when.start.toZonedDateTimeISO(timeZone);
  const end = when.end.toZonedDateTimeISO(timeZone);
  return {
    ...base,
    allDay: false,
    startDate: start.toPlainDate().toString(),
    startTime: timeText(start.toPlainTime()),
    endDate: end.toPlainDate().toString(),
    endTime: timeText(end.toPlainTime()),
  };
}

/**
 * The day a weekly rule without plain days (`FREQ=WEEKLY;INTERVAL=2`, written through the API) repeats on: its first
 * occurrence's weekday, which every occurrence's key shares, so the weekday toggles show it and a change that leaves
 * them alone isn't refused for want of a day, or sent as a new rule. The key, not the occurrence's time, since a moved
 * occurrence's key is still where the rule put it; and in the event's own zone, where the server works out the rule's
 * days, as it does for a BYDAY the toggles show.
 *
 * @param occurrence - An occurrence of the series.
 * @returns The day, or none when the key can't be read.
 */
function ruleWeekday(occurrence: Occurrence): Weekday[] {
  const { when, originalStart } = occurrence;
  try {
    const day = when.allDay
      ? Temporal.PlainDate.from(originalStart)
      : Temporal.Instant.from(originalStart).toZonedDateTimeISO(when.tzid);
    const weekday = WEEKDAYS[day.dayOfWeek - 1];
    return weekday === undefined ? [] : [weekday];
  } catch {
    return [];
  }
}

/**
 * Opens the editor on an occurrence: fetches the series master, for its rule, and, for a changed occurrence of a
 * series, its own override, for its members, which are its own and not the series'; then fills the form.
 *
 * @param occurrence - The occurrence tapped.
 * @param fetchEvent - Reads an event row by id, as GET /events/:id answers.
 * @param timeZone - The household zone, for the wall-clock fields.
 * @returns The form and the master (the event itself, for a single event).
 * @throws Whatever `fetchEvent` throws.
 */
export async function openEventForm(
  occurrence: Occurrence,
  fetchEvent: (id: string) => Promise<CalendarEvent>,
  timeZone: string,
): Promise<{ form: EventForm; master: CalendarEvent }> {
  const [master, override] = await Promise.all([
    fetchEvent(occurrence.eventId),
    occurrence.sourceEventId === occurrence.eventId ? null : fetchEvent(occurrence.sourceEventId),
  ]);
  const own = override ?? master;
  const form = eventFormFrom(
    occurrence,
    { rrule: master.rrule, membersManual: own.membersManual, memberIds: own.memberIds },
    timeZone,
  );
  return { form, master };
}

/**
 * Checks the form.
 *
 * @param form - The fields.
 * @returns The errors, keyed by field; empty when the form can be sent.
 */
export function validateEventForm(form: EventForm): EventFormErrors {
  const errors: EventFormErrors = {};
  if (form.title.trim() === "") errors.title = "title";
  const when = whenOf(form, "UTC");
  if (when === null) {
    errors.end = "invalid";
  } else if (when.allDay) {
    if (Temporal.PlainDate.compare(when.endDate, when.startDate) < 0) errors.end = "before_start";
  } else if (Temporal.Instant.compare(when.end, when.start) <= 0) {
    errors.end = "before_start";
  }
  if (form.repeat === "weekly" && form.weekdays.length === 0) errors.weekdays = "weekdays";
  return errors;
}

/**
 * The body of POST /events for the form.
 *
 * @param form - A valid form.
 * @param timeZone - The household zone the times were typed in.
 * @returns The body.
 * @throws Error for a form that doesn't validate.
 */
export function toNewEventBody(form: EventForm, timeZone: string): NewEventBody {
  const when = whenBodyOf(form, timeZone);
  return {
    ...textFieldsOf(form),
    when,
    rrule: rruleOf(form),
    ...(form.membersManual ? { memberIds: [...form.memberIds] } : {}),
  };
}

/**
 * The body of PATCH /events/:id for the form. Each field goes only when it differs from what the editor opened with,
 * since the server reads its presence. A time or rule that differs from the stored one clears a series' exceptions
 * (later ones, for "this and following"). Leaving the rule out keeps the parts of it the form can't show, such as the
 * UNTIL that a "this and following" change gives the earlier half of a series; sending the simple rule instead would
 * unbound that half and repeat every occurrence the later half has (CAL-4). And a form opened from a changed
 * occurrence holds that occurrence's own title, notes, location, and members: sent unchanged at "all events" or "this
 * and following", they would replace the series' own on every occurrence nobody chose. A "this event only" change
 * sends no rule or calendar, which an override doesn't have: the server ignores them, and the only ones the editor
 * offers it with are weekly days that followed a moved date (`editScopes`), which is the one occurrence's move.
 *
 * @param form - A valid form.
 * @param timeZone - The household zone the times were typed in.
 * @param options - What the change is measured against.
 * @param options.seriesWhen - For an "all events" change, the series master's time (see `seriesWhenOf`).
 * @param options.opened - What the editor opened with; without it every field goes.
 * @param options.occurrenceOnly - For a "this event only" change.
 * @returns The body.
 * @throws Error for a form that doesn't validate.
 */
export function toEventUpdateBody(
  form: EventForm,
  timeZone: string,
  options: {
    readonly seriesWhen?: EventWhen;
    readonly opened?: OpenedEvent;
    readonly occurrenceOnly?: boolean;
  } = {},
): EventUpdateBody {
  const { seriesWhen, opened, occurrenceOnly = false } = options;
  const timeChanged = opened === undefined || !sameFormTime(form, opened.form);
  const repeatChanged = !occurrenceOnly && (opened === undefined || !sameRepeat(form, opened.form));
  const membersChanged = opened === undefined || !sameMembers(form, opened.form);
  const { calendarId, ...text } = changedTextFields(form, opened?.form);
  return {
    ...(occurrenceOnly || calendarId === undefined ? {} : { calendarId }),
    ...text,
    ...(timeChanged
      ? {
          when:
            seriesWhen === undefined
              ? whenBodyOf(form, timeZone)
              : seriesWhenOf(form, timeZone, seriesWhen, seriesShift(form, opened?.form)),
        }
      : {}),
    ...(repeatChanged ? { rrule: rruleOf(form, opened?.rrule ?? null) } : {}),
    ...(membersChanged ? { memberIds: form.membersManual ? [...form.memberIds] : null } : {}),
  };
}

/**
 * The calendar and text fields of a body, trimmed, with blank notes and location as none.
 *
 * @param form - The fields.
 * @returns The part of the body they make.
 */
function textFieldsOf(form: EventForm) {
  return {
    ...(form.calendarId === null ? {} : { calendarId: form.calendarId }),
    title: form.title.trim(),
    description: form.description.trim() === "" ? null : form.description.trim(),
    location: form.location.trim() === "" ? null : form.location.trim(),
  };
}

/**
 * The calendar and text fields that changed from what the editor opened with, compared as they'd be sent.
 *
 * @param form - The fields now.
 * @param opened - The fields the editor opened with; without them every field counts as changed.
 * @returns The part of the body they make.
 */
function changedTextFields(form: EventForm, opened: EventForm | undefined) {
  const now = textFieldsOf(form);
  if (opened === undefined) return now;
  const before = textFieldsOf(opened);
  return {
    ...(now.calendarId === undefined || now.calendarId === before.calendarId
      ? {}
      : { calendarId: now.calendarId }),
    ...(now.title === before.title ? {} : { title: now.title }),
    ...(now.description === before.description ? {} : { description: now.description }),
    ...(now.location === before.location ? {} : { location: now.location }),
  };
}

/**
 * Whether two forms hold the same time. An all-day event's time fields are hidden, so only its days count.
 *
 * @param a - A form.
 * @param b - Another.
 * @returns True when the time is the same.
 */
export function sameFormTime(a: EventForm, b: EventForm): boolean {
  return (
    a.allDay === b.allDay &&
    a.startDate === b.startDate &&
    a.endDate === b.endDate &&
    (a.allDay || (a.startTime === b.startTime && a.endTime === b.endTime))
  );
}

/**
 * Whether two forms hold the same repeat: the choice, and for a weekly one the days, in any order.
 *
 * @param a - A form.
 * @param b - Another.
 * @returns True when the repeat is the same.
 */
export function sameRepeat(
  a: Pick<EventForm, "repeat" | "weekdays">,
  b: Pick<EventForm, "repeat" | "weekdays">,
): boolean {
  return a.repeat === b.repeat && (a.repeat !== "weekly" || sameSet(a.weekdays, b.weekdays));
}

/**
 * Whether two forms hold the same members: both the calendar's defaults, or the same people chosen by hand.
 *
 * @param a - A form.
 * @param b - Another.
 * @returns True when the members are the same.
 */
function sameMembers(a: EventForm, b: EventForm): boolean {
  return (
    a.membersManual === b.membersManual && (!a.membersManual || sameSet(a.memberIds, b.memberIds))
  );
}

/**
 * Whether two lists hold the same values, ignoring order and repeats.
 *
 * @param a - A list.
 * @param b - Another.
 * @returns True when every value of each is in the other.
 */
function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.every((value) => b.includes(value)) && b.every((value) => a.includes(value));
}

/**
 * The series' time after an "all events" edit: the form shows one occurrence, so its time of day and length apply
 * to the series' own first day rather than moving the series to the occurrence's date (CAL-4), which would drop every
 * occurrence before it. When the weekly days followed a moved date, the first day moves as many days as the
 * occurrence did (`seriesShift`).
 *
 * @param form - A valid form, showing one occurrence.
 * @param timeZone - The household zone the times were typed in.
 * @param seriesWhen - The series master's time.
 * @param shift - Days to move the series' first day by.
 * @returns The master's new `when`.
 * @throws Error for a form that doesn't validate.
 */
function seriesWhenOf(
  form: EventForm,
  timeZone: string,
  seriesWhen: EventWhen,
  shift: number,
): EventWhenBody {
  const edited = whenOf(form, timeZone);
  if (edited === null) throw new Error("The form doesn't validate.");
  const seriesDay = (
    seriesWhen.allDay
      ? seriesWhen.startDate
      : seriesWhen.start.toZonedDateTimeISO(timeZone).toPlainDate()
  ).add({ days: shift });
  if (edited.allDay) {
    const { days } = edited.startDate.until(edited.endDate, { largestUnit: "days" });
    return {
      allDay: true,
      startDate: seriesDay.toString(),
      endDate: seriesDay.add({ days }).toString(),
    };
  }
  const start = seriesDay
    .toZonedDateTime({
      timeZone,
      plainTime: edited.start.toZonedDateTimeISO(timeZone).toPlainTime(),
    })
    .toInstant();
  const end = start.add(edited.start.until(edited.end));
  return { allDay: false, start: start.toString(), end: end.toString(), tzid: timeZone };
}

/**
 * How many days an "all events" change moves the series' first day. None, unless the weekly days followed the
 * occurrence to another date (`daysFollowedDate`); then the series moves as many days as the occurrence did, both so
 * DTSTART stays on one of its new days (other calendar apps reading Lantern's feeds count DTSTART as an occurrence
 * whatever the rule, where RFC 5545 leaves it undefined) and so an INTERVAL's weeks, counted from DTSTART's week, still
 * hold the occurrence where it was put: a fortnightly Sunday moved to the Monday after would otherwise land in the
 * other fortnight.
 *
 * @param form - The fields now.
 * @param opened - The fields the editor opened with, if any.
 * @returns The days, negative for earlier.
 */
function seriesShift(form: EventForm, opened: EventForm | undefined): number {
  if (opened === undefined || !daysFollowedDate(form, opened)) return 0;
  // Both dates read: `daysFollowedDate` holds only for two dates with weekdays.
  return Temporal.PlainDate.from(opened.startDate).until(Temporal.PlainDate.from(form.startDate), {
    largestUnit: "days",
  }).days;
}

/**
 * Whether a body's time is the time an event already has.
 *
 * @param body - The time to send.
 * @param current - The stored time.
 * @returns True when they match.
 */
export function sameWhen(body: EventWhenBody, current: EventWhen): boolean {
  if (body.allDay && current.allDay) {
    return (
      body.startDate === current.startDate.toString() && body.endDate === current.endDate.toString()
    );
  }
  if (!body.allDay && !current.allDay) {
    return (
      body.start === current.start.toString() &&
      body.end === current.end.toString() &&
      body.tzid === current.tzid
    );
  }
  return false;
}

/** The parts that end a series, which every rebuilt rule keeps: the form can't show them, nor would a new repeat. */
const ENDING_PARTS = new Set(["UNTIL", "COUNT"]);

/**
 * The RRULE for the repeat choice. Rebuilding a stored rule keeps how it ends (UNTIL or COUNT), so the earlier half of
 * a split series never runs on into the later half; with the same frequency, as when a weekly rule's days change, it
 * keeps every other part too (an INTERVAL, a WKST), since only the days changed.
 *
 * @param form - The repeat and weekdays.
 * @param stored - The rule the event has now, or none for a new event.
 * @returns The rule text, or `null` for no repeat.
 */
export function rruleOf(
  form: Pick<EventForm, "repeat" | "weekdays">,
  stored: string | null = null,
): string | null {
  const simple = simpleRule(form);
  if (simple === null || stored === null) return simple;
  const sameFrequency = repeatFrom(stored).repeat === form.repeat;
  const kept = ruleParts(stored).filter(([name]) => {
    if (name === "FREQ") return false;
    // A weekly rule's days come from the form; any other rule's BYDAY ("2TU") belongs to its frequency.
    if (name === "BYDAY") return sameFrequency && form.repeat !== "weekly";
    return sameFrequency || ENDING_PARTS.has(name);
  });
  return [simple, ...kept.map(([name, value]) => `${name}=${value}`)].join(";");
}

/**
 * The parts of a stored rule that saving the form would drop although the form never showed them, such as an
 * INTERVAL or a monthly rule's "second Tuesday", so the editor can warn first. Only a change of frequency drops any
 * (see `rruleOf`); choosing no repeat drops the whole rule on purpose.
 *
 * @param stored - The rule the event has now, or none.
 * @param form - The repeat and weekdays about to be saved.
 * @returns The names of the parts lost; empty when nothing hidden is.
 */
export function droppedRuleParts(
  stored: string | null,
  form: Pick<EventForm, "repeat" | "weekdays">,
): string[] {
  if (stored === null || form.repeat === "none" || repeatFrom(stored).repeat === form.repeat) {
    return [];
  }
  const parts = ruleParts(stored);
  const weekly = parts.some(([name, value]) => name === "FREQ" && value.toUpperCase() === "WEEKLY");
  return parts
    .filter(([name, value]) => {
      if (name === "FREQ" || ENDING_PARTS.has(name)) return false;
      // A weekly rule's plain days were on show, as the weekday toggles.
      if (name === "BYDAY") return !(weekly && value.split(",").every(isWeekday));
      return true;
    })
    .map(([name]) => name);
}

/**
 * The rule the repeat choice stands for on its own.
 *
 * @param form - The repeat and weekdays.
 * @returns The rule text, or `null` for no repeat.
 */
function simpleRule(form: Pick<EventForm, "repeat" | "weekdays">): string | null {
  switch (form.repeat) {
    case "none":
      return null;
    case "daily":
      return "FREQ=DAILY";
    case "weekly":
      return `FREQ=WEEKLY;BYDAY=${WEEKDAYS.filter((day) => form.weekdays.includes(day)).join(",")}`;
    case "monthly":
      return "FREQ=MONTHLY";
    case "yearly":
      return "FREQ=YEARLY";
  }
}

/**
 * The repeat choice a rule maps to. Rules with parts the editor can't show (an end, an interval, positions) are
 * shown as their frequency. Saving the form leaves such a rule as it is unless the repeat or the days change (see
 * `toEventUpdateBody`), and even then keeps how it ends (see `rruleOf`).
 *
 * @param rrule - The rule text, or none.
 * @returns The choice and, for weekly rules, the days.
 */
export function repeatFrom(rrule: string | null): { repeat: Repeat; weekdays: Weekday[] } {
  if (rrule === null) return { repeat: "none", weekdays: [] };
  const parts = new Map(ruleParts(rrule));
  const freq = (parts.get("FREQ") ?? "").toLowerCase();
  const repeat = REPEATS.find((choice) => choice === freq) ?? "none";
  const weekdays = (parts.get("BYDAY") ?? "").split(",").filter(isWeekday);
  return { repeat, weekdays };
}

/**
 * A rule's parts, in order.
 *
 * @param rrule - `FREQ=WEEKLY;BYDAY=MO` and the like.
 * @returns Name and value pairs, names upper-cased.
 */
function ruleParts(rrule: string): [string, string][] {
  return rrule
    .split(";")
    .map((part) => {
      const [name = "", ...value] = part.split("=");
      return [name.toUpperCase(), value.join("=")] as [string, string];
    })
    .filter(([name]) => name !== "");
}

/**
 * Whether a BYDAY value is a plain weekday code, as the weekday toggles show.
 *
 * @param day - The value, such as `MO` or `2TU`.
 * @returns True for a plain code.
 */
function isWeekday(day: string): day is Weekday {
  return (WEEKDAYS as readonly string[]).includes(day);
}

/**
 * The form's time as the API's `when`, decoded.
 *
 * @param form - The fields.
 * @param timeZone - The household zone.
 * @returns The time, or `null` when a field can't be read.
 */
function whenOf(
  form: EventForm,
  timeZone: string,
):
  | { allDay: true; startDate: Temporal.PlainDate; endDate: Temporal.PlainDate }
  | { allDay: false; start: Temporal.Instant; end: Temporal.Instant }
  | null {
  try {
    if (form.allDay) {
      return {
        allDay: true,
        startDate: Temporal.PlainDate.from(form.startDate),
        endDate: Temporal.PlainDate.from(form.endDate),
      };
    }
    return {
      allDay: false,
      start: Temporal.PlainDateTime.from(`${form.startDate}T${form.startTime}`)
        .toZonedDateTime(timeZone)
        .toInstant(),
      end: Temporal.PlainDateTime.from(`${form.endDate}T${form.endTime}`)
        .toZonedDateTime(timeZone)
        .toInstant(),
    };
  } catch {
    return null;
  }
}

/**
 * The form's time on the wire.
 *
 * @param form - A valid form.
 * @param timeZone - The household zone.
 * @returns The `when` body; the all-day end is the day after the last day.
 * @throws Error for fields that can't be read.
 */
function whenBodyOf(form: EventForm, timeZone: string): EventWhenBody {
  const when = whenOf(form, timeZone);
  if (when === null) throw new Error("The event's time can't be read.");
  if (when.allDay) {
    return {
      allDay: true,
      startDate: when.startDate.toString(),
      endDate: when.endDate.add({ days: 1 }).toString(),
    };
  }
  return { allDay: false, start: when.start.toString(), end: when.end.toString(), tzid: timeZone };
}

/**
 * `HH:MM` for a time input.
 *
 * @param time - The time.
 * @returns The text.
 */
function timeText(time: Temporal.PlainTime): string {
  return time.toString({ smallestUnit: "minute" });
}
