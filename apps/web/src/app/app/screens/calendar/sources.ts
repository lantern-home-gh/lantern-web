// sources.ts: where an occurrence came from, as the calendar's screens treat it: Lantern's own event, an event
// imported from a calendar Lantern doesn't own, or a virtual one worked out when read.

import type { Calendar, Occurrence } from "@app/shared";

/**
 * `local` for Lantern's own events, which can be edited and deleted; `imported` for events stored from somewhere
 * else, whose title and time belong to it; `virtual` for occurrences made from something that isn't an event.
 */
export type OccurrenceOrigin = "local" | "imported" | "virtual";

/**
 * How the calendar treats an occurrence, from its source. Every stored event that isn't Lantern's own is imported: a
 * subscribed feed's, an emailed invite's, or a linked household's. The server refuses changes to its title and time
 * (`read_only_event`) and allows only who it's for and hiding it (CAL-7). Birthdays, holidays, planned meals, and
 * dated to-dos are virtual: nothing on the calendar changes one or counts down to it, and no keyword rule assigns one.
 *
 * @param source - The occurrence's source.
 * @returns Its origin.
 */
export function originOf(source: Occurrence["source"]): OccurrenceOrigin {
  switch (source) {
    case "local":
      return "local";
    // NOTE: `ai` is in the wire's enum, though AI imports write their events as `local`. The server treats every
    // source but `local` as read only, so it counts as imported here too.
    case "feed":
    case "email":
    case "linked":
    case "ai":
      return "imported";
    case "birthday":
    case "holiday":
    case "meal":
    case "todo":
      return "virtual";
  }
}

/**
 * Whether a calendar holds imported events, which can be hidden from the calendar and shown again from the
 * calendar's settings: a subscribed calendar, the invites from the inbox, or a linked household's.
 *
 * @param kind - The calendar's kind.
 * @returns Whether it does.
 */
export function holdsImportedEvents(kind: Calendar["kind"]): boolean {
  return kind === "feed" || kind === "invited" || kind === "linked";
}
