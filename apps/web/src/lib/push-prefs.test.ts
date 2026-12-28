// push-prefs.test.ts: which notification switches each role sees, and the whole prefs each change sends.

import { DEFAULT_PUSH_PREFS } from "@app/shared";
import { describe, expect, it } from "vitest";
import { kindsFor, withPref } from "./push-prefs";

describe("kindsFor", () => {
  it("offers reward requests and the household's chores only to those who decide and look after them", () => {
    const all = [
      "rewardRequests",
      "rewardDecisions",
      "eventReminders",
      "choreReminders",
      "householdChoreReminders",
    ];
    expect(kindsFor("admin")).toEqual(all);
    expect(kindsFor("adult")).toEqual(all);
    expect(kindsFor("child")).toEqual(["rewardDecisions", "eventReminders", "choreReminders"]);
  });
});

describe("withPref", () => {
  // The server replaces a browser's prefs with what it's sent, so a change carries every other field as it was.
  it("changes one field and keeps the rest", () => {
    const prefs = withPref(DEFAULT_PUSH_PREFS, "eventReminders", true);
    expect(withPref(prefs, "eventLeadMinutes", 30)).toEqual({
      ...DEFAULT_PUSH_PREFS,
      eventReminders: true,
      eventLeadMinutes: 30,
    });
    expect(DEFAULT_PUSH_PREFS.eventReminders).toBe(false);
  });
});
