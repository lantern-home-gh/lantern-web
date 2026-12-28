// groups.test.ts: Settings → Calendars groups the calendars by where they come from, subscriptions by their provider,
// in the page's order, keeping the calendars' own order within a group.

import type { Calendar } from "@app/shared";
import { describe, expect, it } from "vitest";
import { calendarGroups } from "./groups";

/**
 * A calendar of a kind, its name its id.
 *
 * @param name - Its name, also its id.
 * @param kind - Its kind.
 * @param provider - A subscription's provider.
 * @returns The calendar.
 */
function calendar(
  name: string,
  kind: Calendar["kind"],
  provider?: NonNullable<Calendar["subscription"]>["provider"],
): Calendar {
  return {
    id: name,
    kind,
    name,
    color: "teal",
    visible: true,
    sortOrder: 0,
    defaultMemberIds: [],
    subscription:
      provider === undefined
        ? null
        : {
            host: `${provider}.example`,
            provider,
            intervalMinutes: 15,
            lastSyncedAt: null,
            errorCode: null,
          },
    holiday: null,
  };
}

const names = (groups: ReturnType<typeof calendarGroups>) =>
  groups.map((group) => [group.key, group.calendars.map((entry) => entry.name)]);

describe("calendarGroups (#1190)", () => {
  it("groups the calendars by where they come from, in the page's order", () => {
    const groups = calendarGroups([
      calendar("Birthdays", "birthdays"),
      calendar("Work", "feed", "google"),
      calendar("Family", "local"),
      calendar("Holidays in Scotland", "holiday"),
      calendar("Home", "feed", "icloud"),
      calendar("Garcia's Family", "linked"),
      calendar("Club", "feed", "other"),
      calendar("Invited", "invited"),
      calendar("Meals", "meals"),
      calendar("Private", "feed", "proton"),
      calendar("To-dos", "todos"),
    ]);
    expect(names(groups)).toEqual([
      ["local", ["Family"]],
      ["icloud", ["Home"]],
      ["google", ["Work"]],
      ["proton", ["Private"]],
      ["otherFeeds", ["Club"]],
      ["holiday", ["Holidays in Scotland"]],
      ["linked", ["Garcia's Family"]],
      ["invited", ["Invited"]],
      ["builtIn", ["Birthdays", "Meals", "To-dos"]],
    ]);
  });

  it("keeps the calendars' order within a group, and leaves out the empty groups", () => {
    const groups = calendarGroups([
      calendar("Kids", "local"),
      calendar("Shared", "feed", "icloud"),
      calendar("Family", "local"),
      calendar("Spouse", "feed", "icloud"),
    ]);
    expect(names(groups)).toEqual([
      ["local", ["Kids", "Family"]],
      ["icloud", ["Shared", "Spouse"]],
    ]);
  });

  // A subscribed calendar without its subscription's details is still a subscription, from somewhere else.
  it("puts a subscription without a provider with the other subscriptions", () => {
    expect(names(calendarGroups([calendar("Old feed", "feed")]))).toEqual([
      ["otherFeeds", ["Old feed"]],
    ]);
  });
});
