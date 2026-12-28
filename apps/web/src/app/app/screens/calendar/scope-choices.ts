// scope-choices.ts: which of "this event only", "this and following", and "all events" a change to a repeating event
// can be saved at, and what each would leave out that the form shows, so no choice silently ignores part of an edit.

import type { EventScope } from "@app/shared";
import {
  daysFollowedDate,
  sameFormTime,
  sameRepeat,
  startDayLeftOut,
  type EventForm,
} from "./form";

/** What a choice does differently from what the form shows; message keys under `app.calendar.scope.notes`. */
export type ScopeNote = "keepsRepeat" | "keepsDay" | "skipsStart";

/** The scope question's choices for an edit. */
export interface ScopeChoices {
  /** The scopes offered, in the dialog's order. */
  readonly choices: readonly EventScope[];
  /** A note under each choice that needs one. */
  readonly notes: Readonly<Partial<Record<EventScope, ScopeNote>>>;
}

/**
 * The choices for saving a change to a repeating event, measured against what the editor opened with.
 *
 * - "This event only" is left out when the repeat was changed by hand or the calendar changed: one occurrence is an
 *   override row, which has neither of its own, so the server ignores both there and the save would look lost. Weekly
 *   days that only followed a moved date (`daysFollowedDate`) are the occurrence's move, which it makes alone: the
 *   note says the others keep their day.
 * - "All events" takes the form's time of day to the series' own first day, never its date (see `toEventUpdateBody`),
 *   so a moved date gets a note, unless the weekly days changed and carry the series to its new days themselves.
 * - "This and following" starts a new series at the form's time when that changed, and one starting on a day its
 *   weekly days leave out first happens on the next day chosen, since the engine skips such a DTSTART: a note says so.
 *
 * @param form - The fields now.
 * @param opened - The fields the editor opened with.
 * @returns The choices and their notes.
 */
export function editScopes(form: EventForm, opened: EventForm): ScopeChoices {
  const followed = daysFollowedDate(form, opened);
  const repeatByHand = !sameRepeat(form, opened) && !followed;
  const calendarChanged = form.calendarId !== null && form.calendarId !== opened.calendarId;
  const oneAllowed = !repeatByHand && !calendarChanged;
  const notes: Partial<Record<EventScope, ScopeNote>> = {};
  if (oneAllowed && followed) notes.this = "keepsRepeat";
  if (!sameFormTime(form, opened) && startDayLeftOut(form) !== null) notes.following = "skipsStart";
  const daysMove = form.repeat === "weekly" && !sameRepeat(form, opened);
  if (form.startDate !== opened.startDate && !daysMove) notes.all = "keepsDay";
  return {
    choices: oneAllowed ? ["this", "following", "all"] : ["following", "all"],
    notes,
  };
}
