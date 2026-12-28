// groups.ts: Settings → Calendars' groups: the household's calendars by where they come from (#1190).

import type { Calendar } from "@app/shared";

/** A group's key, which also names its heading under `app.calendars.groups`. */
export type CalendarGroupKey =
  | "local"
  | "icloud"
  | "google"
  | "proton"
  | "otherFeeds"
  | "holiday"
  | "linked"
  | "invited"
  | "builtIn";

/** The groups in the order the page shows them: Lantern's own first, the built-in overlays last. */
const ORDER: readonly CalendarGroupKey[] = [
  "local",
  "icloud",
  "google",
  "proton",
  "otherFeeds",
  "holiday",
  "linked",
  "invited",
  "builtIn",
];

/** A group of calendars, under its heading. */
export interface CalendarGroup {
  readonly key: CalendarGroupKey;
  readonly calendars: readonly Calendar[];
}

/**
 * Where a calendar comes from: Lantern's own, a subscription by its provider (from its host), holidays, a linked
 * household, the inbox's invitations, or one of the built-in overlays.
 *
 * @param calendar - The calendar.
 * @returns Its group.
 */
function groupOf(calendar: Calendar): CalendarGroupKey {
  switch (calendar.kind) {
    case "local":
      return "local";
    case "feed": {
      const provider = calendar.subscription?.provider ?? "other";
      return provider === "other" ? "otherFeeds" : provider;
    }
    case "holiday":
    case "linked":
    case "invited":
      return calendar.kind;
    case "birthdays":
    case "meals":
    case "todos":
      return "builtIn";
  }
}

/**
 * The calendars by where they come from, each group keeping the calendars' order and only the groups with any.
 *
 * @param calendars - The household's calendars, in their order.
 * @returns The groups, in {@link ORDER}.
 */
export function calendarGroups(calendars: readonly Calendar[]): readonly CalendarGroup[] {
  const byGroup = new Map<CalendarGroupKey, Calendar[]>();
  for (const calendar of calendars) {
    const key = groupOf(calendar);
    byGroup.set(key, [...(byGroup.get(key) ?? []), calendar]);
  }
  return ORDER.flatMap((key) => {
    const group = byGroup.get(key);
    return group === undefined ? [] : [{ key, calendars: group }];
  });
}
