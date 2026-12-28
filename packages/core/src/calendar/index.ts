// index.ts: the calendar module's public surface: records, expansion, bounds, keys, and validation.

export { BIRTHDAYS_CALENDAR_NAME, birthdayOccurrences } from "./birthdays";
export { MEALS_CALENDAR_NAME } from "./meals";
export { TODOS_CALENDAR_NAME } from "./todos";
export { createCalendar, createHolidayCalendar, deleteCalendar, updateCalendar } from "./calendars";
export {
  createCountdown,
  deleteCountdown,
  listCountdowns,
  nextBirthday,
  updateCountdown,
} from "./countdowns";
export { listHolidayCountries, listHolidayRegions } from "./holidays";
export {
  createMemberRule,
  deleteMemberRule,
  listMemberRules,
  updateMemberRule,
} from "./member-rules";
export { compileRule, ruleAssigner, type RuleRecord } from "./rules";
export {
  createEvent,
  deleteEvent,
  getEvent,
  listCalendars,
  listHiddenEvents,
  listOccurrences,
  updateEvent,
  type EventScope,
} from "./events";
export {
  expandOccurrences,
  endInstant,
  occurrenceAt,
  occurrencesBefore,
  startInstant,
  type ExpandInput,
} from "./expand";
export { compareKeys, ruleAfterSplit, ruleEndingBefore, untilBefore } from "./scopes";
export { canonicalOriginalStart, originalStartOf, parseOriginalStart } from "./keys";
export { spanOf, type Span } from "./span";
export { assertEventShape, assertRrule, assertWhen } from "./validate";
export type {
  AllDayWhen,
  CalendarRecord,
  EventRecord,
  InstantRange,
  Occurrence,
  OriginalStart,
  TimedWhen,
  When,
} from "./types";
