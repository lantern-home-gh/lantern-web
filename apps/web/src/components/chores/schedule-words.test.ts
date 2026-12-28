// schedule-words.test.ts: a chore's schedule in words, through the real English messages, for each kind and the
// spellings people read: "every other", ordinals, and the last day or weekday of a month.

import { Temporal, type ScheduleForm } from "@app/shared";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { scheduleWords } from "./schedule-words";

const t = createTranslator({ locale: "en", messages: en, namespace: "chores.schedule" });
const START = Temporal.PlainDate.from("2031-03-12");

/**
 * The words for a schedule, in English.
 *
 * @param form - The schedule.
 * @returns Its words.
 */
function words(form: ScheduleForm): string {
  return scheduleWords(form, START, "en-US", (key, values) => t(key, values));
}

describe("scheduleWords", () => {
  it.each<readonly [ScheduleForm, string]>([
    [{ kind: "once" }, "Once, on Wednesday, March 12"],
    [{ kind: "daily", every: 1 }, "Every day"],
    [{ kind: "daily", every: 2 }, "Every other day"],
    [{ kind: "daily", every: 3 }, "Every 3 days"],
    [{ kind: "weekdays" }, "Every weekday"],
    [{ kind: "weekly", every: 1, days: [1, 4] }, "Every Monday and Thursday"],
    [{ kind: "weekly", every: 2, days: [2] }, "Every other Tuesday"],
    [
      { kind: "weekly", every: 3, days: [1, 3, 5] },
      "Every 3 weeks on Monday, Wednesday, and Friday",
    ],
    [{ kind: "monthly_day", every: 1, day: 1 }, "On the 1st of every month"],
    [{ kind: "monthly_day", every: 2, day: 22 }, "On the 22nd of every other month"],
    [{ kind: "monthly_day", every: 6, day: 13 }, "On the 13th of every 6 months"],
    [{ kind: "monthly_day", every: 1, day: -1 }, "On the last day of every month"],
    [
      { kind: "monthly_weekday", every: 1, nth: 2, weekday: 3 },
      "On the second Wednesday of every month",
    ],
    [
      { kind: "monthly_weekday", every: 1, nth: -1, weekday: 5 },
      "On the last Friday of every month",
    ],
  ])("CHR-1: words %j as %s", (form, expected) => {
    expect(words(form)).toBe(expected);
  });
});
