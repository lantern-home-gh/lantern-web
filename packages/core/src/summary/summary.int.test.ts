// summary.int.test.ts: the widgets' summary against the demo household: the same day, chores, and grocery list the
// app's own readers give, a few of each, and only for a person who reads the household's records.

import { SUMMARY_LIMITS, Temporal, placeAnyoneDone } from "@app/shared";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../auth/auth";
import { choreDay } from "../chores/day";
import { getDb } from "../db";
import { ForbiddenError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { listBoard } from "../lists/board";
import type { Principal } from "../principal";
import { seedDemo } from "../seed/seed";
import { memberSummary } from "./summary";

const db = getDb();
const TODAY = Temporal.PlainDate.from("2031-03-12");
let admin: Principal;
let contributor: Principal;
let now: Temporal.Instant;

beforeAll(async () => {
  const auth = createAuth(db, {
    APP_BASE_URL: "http://localhost:3000",
    APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
  });
  const seeded = await seedDemo(db, { auth, today: TODAY, logger: pino({ level: "silent" }) });
  const principalOf = async (email: string): Promise<Principal> => {
    const user = await db.user.findUniqueOrThrow({ where: { email }, include: { member: true } });
    return user.member === null
      ? { kind: "user", userId: user.id, memberId: null, role: null }
      : { kind: "user", userId: user.id, memberId: user.member.id, role: user.member.role };
  };
  admin = await principalOf(seeded.email);
  contributor = await principalOf(seeded.contributorEmail);
  // Half past six in the morning on the household's own clock.
  const { timeZone } = await getHouseholdIntl(db);
  now = TODAY.toZonedDateTime({ timeZone, plainTime: "06:30" }).toInstant();
}, 30_000);

afterAll(async () => {
  await db.$disconnect();
});

describe("memberSummary", () => {
  it("APP-7: says what the app's own readers say about today, a few of each", async () => {
    const summary = await memberSummary(db, admin, now);
    expect(summary.date.toString()).toBe(TODAY.toString());

    expect(summary.agenda.length).toBeLessThanOrEqual(SUMMARY_LIMITS.agenda);
    for (const entry of summary.agenda) {
      expect(["meal", "todo"]).not.toContain(entry.source);
      if (!entry.when.allDay) {
        expect(Temporal.Instant.compare(entry.when.end, now)).toBeGreaterThan(0);
      }
    }

    // Their column as Home's card counts it, with anyone's chores they did (decision 1188).
    const day = await choreDay(db, admin, TODAY);
    const mine = placeAnyoneDone(day.columns, day.anyone).columns.find(
      (column) => column.memberId === (admin.kind === "user" ? admin.memberId : null),
    );
    expect(summary.chores.due).toBe(mine?.occurrences.length ?? 0);
    expect(summary.chores.done).toBe(
      mine?.occurrences.filter((occurrence) => occurrence.completion !== null).length ?? 0,
    );
    expect(summary.chores.next.length).toBeLessThanOrEqual(SUMMARY_LIMITS.chores);

    const grocery = (await listBoard(db, admin)).find((list) => list.isDefaultGrocery);
    expect(summary.grocery.unchecked).toBe(grocery?.uncheckedCount);
    expect(summary.grocery.unchecked).toBeGreaterThan(0);
    expect(summary.grocery.next.length).toBe(
      Math.min(SUMMARY_LIMITS.grocery, summary.grocery.unchecked),
    );
  });

  it("is a person's own, and not the contributor's, who reads no records", async () => {
    const display: Principal = {
      kind: "device",
      deviceId: "0190f3a0-0000-7000-8000-000000000001",
      permissions: { editEvents: false, editLists: false },
    };
    await expect(memberSummary(db, display, now)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(memberSummary(db, contributor, now)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
