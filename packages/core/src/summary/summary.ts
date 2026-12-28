// summary.ts: the signed-in member's day in brief, for the mobile app's widgets: today's agenda, their chores, and the
// grocery list, read through the screens' own readers so a widget never says other than the app.

import { SUMMARY_LIMITS, Temporal, itemName, nowInstant, type Summary } from "@app/shared";
import { listOccurrences } from "../calendar/events";
import { choreDay } from "../chores/day";
import { householdDate } from "../chores/schedule";
import type { Db } from "../db";
import { ForbiddenError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { listBoard } from "../lists/board";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { memberChores } from "./chores";

/**
 * The summary.
 *
 * @param db - The database.
 * @param principal - A signed-in member (the app's widgets are a person's): `records.read`, so not the contributor.
 * @param now - The current time; tests inject one.
 * @returns Today by the household's clock, its events not over yet, the member's chores (anyone's they did among them),
 *   and the grocery list.
 * @throws ForbiddenError for a display or anyone who can't read the household's records.
 */
export async function memberSummary(
  db: Db,
  principal: Principal,
  now: Temporal.Instant = nowInstant(),
): Promise<Summary> {
  if (principal.kind !== "user") throw new ForbiddenError("A summary is a person's own.");
  authorize(principal, "records.read");
  const { timeZone } = await getHouseholdIntl(db);
  // Today on the household's wall clock, from its midnight to the next, whatever the phone's own zone.
  const date = householdDate(now, timeZone);
  const start = date.toZonedDateTime({ timeZone }).toInstant();
  const end = date.add({ days: 1 }).toZonedDateTime({ timeZone }).toInstant();
  const [occurrences, day, board] = await Promise.all([
    listOccurrences(db, principal, { start, end }),
    choreDay(db, principal, date),
    listBoard(db, principal),
  ]);

  const agenda = occurrences
    .filter(
      (occurrence) =>
        occurrence.source !== "meal" &&
        occurrence.source !== "todo" &&
        (occurrence.when.allDay || Temporal.Instant.compare(occurrence.when.end, now) > 0),
    )
    .slice(0, SUMMARY_LIMITS.agenda)
    .map(({ title, when, color, source }) => ({ title, when, color, source }));

  // Theirs as Home's card counts them, with anyone's they did (decision 1188).
  const chores = memberChores(day, principal.memberId);

  const grocery = board.find((list) => list.isDefaultGrocery);
  return {
    date,
    agenda,
    chores,
    grocery: {
      unchecked: grocery?.uncheckedCount ?? 0,
      next: (grocery?.items ?? [])
        .filter((item) => !item.checked)
        .slice(0, SUMMARY_LIMITS.grocery)
        .map(itemName),
    },
  };
}
