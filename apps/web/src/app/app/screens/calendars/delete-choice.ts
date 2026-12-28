// delete-choice.ts: what a calendar's editor offers for removing it, from its kind and the calendars beside it, as
// the server allows it.

import type { Calendar } from "@app/shared";

/**
 * How a calendar can go: `unsubscribe` from a feed, `holiday` (deleted, and added again at any time), `delete` with
 * its events, `last` for the household's last local calendar (kept, so new events have somewhere to go), `linked`
 * for a linked household's (it leaves when they stop sharing it, or on unlinking), or `none` for the built-in
 * overlays, which only show or hide.
 */
export type DeleteChoice = "unsubscribe" | "holiday" | "delete" | "last" | "linked" | "none";

/**
 * How the editor offers to remove a calendar. Only a local calendar can be the last one kept: the server counts live
 * local calendars alone (`deleteCalendar`), so a sole holiday or invited calendar can still go. A linked calendar's
 * copy is the sharing household's, and its next push would bring it back, so the server never deletes one.
 *
 * @param kind - The calendar's kind.
 * @param calendars - Every live calendar, the one being edited among them.
 * @returns The choice.
 */
export function deleteChoice(
  kind: Calendar["kind"],
  calendars: readonly Pick<Calendar, "kind">[],
): DeleteChoice {
  switch (kind) {
    case "feed":
      return "unsubscribe";
    case "holiday":
      return "holiday";
    case "linked":
      return "linked";
    case "birthdays":
    case "meals":
    case "todos":
      return "none";
    case "local":
      return calendars.filter((calendar) => calendar.kind === "local").length <= 1
        ? "last"
        : "delete";
    case "invited":
      return "delete";
  }
}
