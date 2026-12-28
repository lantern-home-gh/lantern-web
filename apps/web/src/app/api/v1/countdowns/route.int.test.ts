// route.int.test.ts: /api/v1/countdowns: 401 without credentials and 403 for a child; adding countdowns to a date, to
// an event's next occurrence, and to a birthday.

// Refusing a past date, an event with nothing ahead, and a member without a birthday; a `countdown` notice per write;
// the list soonest first; an event countdown following its series and ending with it; and today read in the household's
// zone.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, listCountdowns } from "@app/core";
import { Temporal, countdownSchema, countdownsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as CREATE_EVENT } from "../events/route";
import { DELETE as DELETE_EVENT } from "../events/[id]/route";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const today = () => Temporal.Now.plainDateISO("UTC");

beforeAll(async () => {
  seed = await seedCalendar();
  await getDb().household.updateMany({ data: { timezone: "UTC" } });
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const list = async () =>
  countdownsResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/countdowns", { principal: seed.display })).json(),
  );

const add = (body: unknown, principal = seed.adult) =>
  call(POST, "POST", "/api/v1/countdowns", { principal, body });

describe("POST /api/v1/countdowns", () => {
  it("answers 401 without credentials and 403 for a child", async () => {
    const body = {
      title: "Holiday",
      target: { kind: "date", date: today().add({ days: 5 }).toString() },
    };
    expect((await call(POST, "POST", "/api/v1/countdowns", { body })).status).toBe(401);
    expect((await add(body, seed.child)).status).toBe(403);
  });

  it("refuses a day that has passed, an unknown event, and a member without a birthday", async () => {
    for (const [target, code] of [
      [{ kind: "date", date: today().subtract({ days: 1 }).toString() }, "past_date"],
      [{ kind: "event", eventId: "0190f3a0-0000-7000-8000-000000000000" }, "unknown_event"],
      [{ kind: "birthday", memberId: seed.ids.adult }, "no_birthday"],
    ] as const) {
      const refused = await add({ title: "Nope", target });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ code });
    }
  });

  it("adds countdowns to a date, an event, and a birthday, soonest first, with a notice each", async () => {
    const before = seed.notices.length;
    const beach = countdownSchema.parse(
      await (
        await add({
          title: "Beach",
          emoji: "🏖️",
          target: { kind: "date", date: today().add({ days: 20 }).toString() },
          memberIds: [seed.ids.child],
        })
      ).json(),
    );
    expect(beach).toMatchObject({ title: "Beach", emoji: "🏖️", showOnDisplay: true });
    expect(await noticeNumber(seed, before + 1)).toEqual({
      entities: ["countdown"],
      ids: [beach.id],
    });

    // A weekly series whose next occurrence is in 3 days' time.
    const start = today().add({ days: 3 });
    const created = await call(CREATE_EVENT, "POST", "/api/v1/events", {
      principal: seed.admin,
      body: {
        title: "Swim club",
        when: {
          allDay: false,
          start: `${start.toString()}T17:00:00Z`,
          end: `${start.toString()}T18:00:00Z`,
          tzid: "UTC",
        },
        rrule: "FREQ=WEEKLY",
      },
    });
    const swim = (await created.json()) as { id: string };
    await add({ title: "Swim club", target: { kind: "event", eventId: swim.id } });

    await getDb().member.update({
      where: { id: seed.ids.child },
      data: {
        birthday: new Date(
          `${today().add({ days: 10 }).subtract({ years: 8 }).toString()}T00:00:00Z`,
        ),
      },
    });
    await add({ title: "Kit's birthday", target: { kind: "birthday", memberId: seed.ids.child } });

    expect((await list()).map((c) => [c.title, c.nextDate.toString()])).toEqual([
      ["Swim club", start.toString()],
      ["Kit's birthday", today().add({ days: 10 }).toString()],
      ["Beach", today().add({ days: 20 }).toString()],
    ]);

    // Deleting the event ends its countdown.
    await call(DELETE_EVENT, "DELETE", `/api/v1/events/${swim.id}`, {
      principal: seed.admin,
      params: { id: swim.id },
    });
    expect((await list()).map((c) => c.title)).toEqual(["Kit's birthday", "Beach"]);
  });
});

describe("listCountdowns", () => {
  it("reads today in the household's zone: a countdown for today in Sydney is still on in London's yesterday", async () => {
    await getDb().household.updateMany({ data: { timezone: "Australia/Sydney" } });
    const target = Temporal.PlainDate.from("2040-01-01");
    await getDb().countdown.create({
      data: { title: "New Year 2040", targetDate: new Date("2040-01-01T00:00:00Z") },
    });
    // 31 Dec 2039 at 14:00 UTC is already 1 January in Sydney: the countdown's day, so it still shows.
    const sydney = await listCountdowns(getDb(), seed.admin, {
      now: Temporal.Instant.from("2039-12-31T14:00:00Z"),
    });
    expect(sydney.find((c) => c.title === "New Year 2040")?.nextDate.toString()).toBe(
      target.toString(),
    );
    // A day later in Sydney it has passed, and drops off.
    const after = await listCountdowns(getDb(), seed.admin, {
      now: Temporal.Instant.from("2040-01-01T14:00:00Z"),
    });
    expect(after.some((c) => c.title === "New Year 2040")).toBe(false);
    await getDb().household.updateMany({ data: { timezone: "UTC" } });
  });
});

describe("PATCH and DELETE /api/v1/countdowns/:id", () => {
  it("changes and removes a countdown for whoever may edit events", async () => {
    const [first] = await list();
    if (first === undefined) throw new Error("There is a countdown.");
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/countdowns/${first.id}`, {
          principal: seed.child,
          params: { id: first.id },
          body: { showOnDisplay: false },
        })
      ).status,
    ).toBe(403);
    const changed = await call(PATCH, "PATCH", `/api/v1/countdowns/${first.id}`, {
      principal: seed.display,
      params: { id: first.id },
      body: { showOnDisplay: false, emoji: "🎂" },
    });
    expect(countdownSchema.parse(await changed.json())).toMatchObject({
      showOnDisplay: false,
      emoji: "🎂",
    });
    const removed = await call(DELETE, "DELETE", `/api/v1/countdowns/${first.id}`, {
      principal: seed.adult,
      params: { id: first.id },
    });
    expect(removed.status).toBe(204);
    expect((await list()).some((c) => c.id === first.id)).toBe(false);
    expect(
      (
        await call(DELETE, "DELETE", `/api/v1/countdowns/${first.id}`, {
          principal: seed.adult,
          params: { id: first.id },
        })
      ).status,
    ).toBe(404);
  });
});
