// constraints.int.test.ts: the hand-written parts of the calendar_events migration hold in a real database: one
// master per series (NULLS NOT DISTINCT), the all-day and timed shape checks, and no rule on an override.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

const CALENDAR = "0199e000-0000-7000-8000-000000000001";

/**
 * Inserts an event row with raw SQL, so a refused row surfaces as the database error.
 *
 * @param columns - Column overrides, SQL-ready.
 * @returns The insert.
 */
function insert(columns: Record<string, string | null>): Promise<unknown> {
  const base: Record<string, string | null> = {
    id: "gen_random_uuid()",
    calendar_id: `'${CALENDAR}'`,
    uid: "'series@lantern'",
    recurrence_id: "NULL",
    title: "'t'",
    all_day: "false",
    start_at: "'2026-01-01T09:00:00Z'",
    end_at: "'2026-01-01T10:00:00Z'",
    tzid: "'UTC'",
    start_date: "NULL",
    end_date: "NULL",
    rrule: "NULL",
    span_start: "'2026-01-01T09:00:00Z'",
    span_end: "'2026-01-01T10:00:00Z'",
    updated_at: "now()",
    ...columns,
  };
  const names = Object.keys(base).map((name) => `"${name}"`);
  const values = Object.values(base).map((value) => value ?? "NULL");
  return db.$executeRawUnsafe(
    `INSERT INTO "event" (${names.join(", ")}) VALUES (${values.join(", ")})`,
  );
}

describe("calendar_events constraints", () => {
  it("allows one master per series, and overrides keyed by original start", async () => {
    await db.calendar.create({ data: { id: CALENDAR, name: "Family", color: "slate" } });

    await insert({});
    await expect(insert({})).rejects.toThrow(/event_calendar_id_uid_recurrence_id_key/);
    await insert({ recurrence_id: "'2026-01-08T09:00:00Z'" });
    await expect(insert({ recurrence_id: "'2026-01-08T09:00:00Z'" })).rejects.toThrow(
      /event_calendar_id_uid_recurrence_id_key/,
    );
  });

  it("refuses rows whose columns don't match all_day, and ends before starts", async () => {
    await expect(insert({ uid: "'a'", all_day: "true" })).rejects.toThrow(/event_when_check/);
    await expect(insert({ uid: "'b'", tzid: "NULL" })).rejects.toThrow(/event_when_check/);
    await expect(insert({ uid: "'c'", end_at: "'2026-01-01T09:00:00Z'" })).rejects.toThrow(
      /event_when_check/,
    );
    await expect(
      insert({
        uid: "'d'",
        all_day: "true",
        start_at: "NULL",
        end_at: "NULL",
        tzid: "NULL",
        start_date: "'2026-01-02'",
        end_date: "'2026-01-02'",
      }),
    ).rejects.toThrow(/event_when_check/);
    await insert({
      uid: "'e'",
      all_day: "true",
      start_at: "NULL",
      end_at: "NULL",
      tzid: "NULL",
      start_date: "'2026-01-02'",
      end_date: "'2026-01-03'",
    });
  });

  it("refuses an override with a rule", async () => {
    await expect(
      insert({ uid: "'f'", recurrence_id: "'2026-01-08T09:00:00Z'", rrule: "'FREQ=DAILY'" }),
    ).rejects.toThrow(/event_override_check/);
  });
});
