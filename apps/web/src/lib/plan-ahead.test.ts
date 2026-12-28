// plan-ahead.test.ts: the week to plan offline, from the weeks a device has kept, and the device's choice to open
// Meals on it, with storage that throws.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { keptWeekToPlan, readOpenOnWeekToPlan, writeOpenOnWeekToPlan } from "./plan-ahead";

const thisWeek = Temporal.PlainDate.from("2031-11-17");

/**
 * Kept weeks by first day, each with that many meals.
 *
 * @param meals - Meals per kept week.
 * @returns The lookup.
 */
const kept = (meals: Record<string, number>) => (start: Temporal.PlainDate) => {
  const count = meals[start.toString()];
  return count === undefined
    ? undefined
    : { entries: Array.from({ length: count }, () => ({}) as never) };
};

describe("keptWeekToPlan", () => {
  it("MEAL-9: offline, is the first kept week with no meal", () => {
    expect(keptWeekToPlan(thisWeek, kept({ "2031-11-24": 0 }))?.toString()).toBe("2031-11-24");
    expect(keptWeekToPlan(thisWeek, kept({ "2031-11-24": 3, "2031-12-01": 0 }))?.toString()).toBe(
      "2031-12-01",
    );
  });

  it("MEAL-9: offline, is nothing when the next kept week is planned and the one after isn't kept", () => {
    expect(keptWeekToPlan(thisWeek, kept({ "2031-11-24": 2 }))).toBeNull();
    expect(keptWeekToPlan(thisWeek, kept({}))).toBeNull();
  });
});

describe("the choice to open Meals on the week to plan", () => {
  /**
   * Storage in memory.
   *
   * @returns It.
   */
  const memory = () => {
    const held = new Map<string, string>();
    return {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => {
        held.set(key, value);
      },
      removeItem: (key: string) => {
        held.delete(key);
      },
    };
  };

  it("MEAL-9: starts off, and keeps being turned on and off", () => {
    const storage = memory();
    expect(readOpenOnWeekToPlan(storage)).toBe(false);
    writeOpenOnWeekToPlan(true, storage);
    expect(readOpenOnWeekToPlan(storage)).toBe(true);
    writeOpenOnWeekToPlan(false, storage);
    expect(readOpenOnWeekToPlan(storage)).toBe(false);
  });

  it("MEAL-9: reads off, and doesn't throw, when storage throws", () => {
    const refusing = {
      getItem: (): string | null => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(readOpenOnWeekToPlan(refusing)).toBe(false);
    expect(() => {
      writeOpenOnWeekToPlan(true, refusing);
    }).not.toThrow();
  });
});
