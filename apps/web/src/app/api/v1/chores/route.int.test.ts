// route.int.test.ts: /api/v1/chores: 401 without credentials; every role and a display read the chores; adults add,
// change, pause, and delete them, while a child, a display without a PIN, and the contributor can't.

// A chore is saved with its schedule, its due times in order, and its assignees in rotation order; a schedule outside
// the engine's subset and an assignee who isn't a member are refused; new assignees restart the turns from the
// household's today; deleting is soft; and each write is announced and audited.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { choreSchema, choresResponseSchema, nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const add = (body: unknown, principal = seed.adult) =>
  call(POST, "POST", "/api/v1/chores", { principal, body });
const patch = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/chores/${id}`, { principal, body, params: { id } });
const remove = (id: string, principal = seed.adult) =>
  call(DELETE, "DELETE", `/api/v1/chores/${id}`, { principal, params: { id } });
const chores = async (principal = seed.adult) =>
  choresResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/chores", { principal })).json(),
  );

const CATS = {
  title: "Feed the cats",
  emoji: "🐈",
  rrule: "FREQ=DAILY",
  startsOn: "2031-03-03",
  dueTimes: ["18:00", "07:30"],
};

describe("/api/v1/chores", () => {
  it("answers 401 without credentials, and shows every role but the contributor, and a display the chores", async () => {
    expect((await call(GET, "GET", "/api/v1/chores")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/chores", { principal })).status).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect((await call(GET, "GET", "/api/v1/chores", { principal: seed.contributor })).status).toBe(
      403,
    );
  });

  it("refuses a child, a display without a PIN, and the contributor", async () => {
    expect(await (await add(CATS, seed.child)).json()).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect(await (await add(CATS, seed.display)).json()).toMatchObject({ code: "pin_required" });
    expect((await add(CATS, seed.contributor)).status).toBe(403);
    expect(await chores()).toEqual([]);
  });

  // Feeding the cats morning and evening, anyone's (#535).
  it("CHR-1: adds a chore with its due times in order, anyone's, and announces and audits it", async () => {
    const before = seed.notices.length;
    const response = await add(CATS);
    expect(response.status).toBe(201);
    const chore = choreSchema.parse(await response.json());
    expect(chore).toMatchObject({
      title: "Feed the cats",
      dueTimes: ["07:30", "18:00"],
      assigneeIds: [],
      points: 0,
      showOnDisplay: true,
      rotation: "none",
      missedPolicy: "expire",
      active: true,
    });
    expect(chore.startsOn.toString()).toBe("2031-03-03");
    expect((await noticeNumber(seed, before + 1)).entities).toEqual(["chore"]);
    expect(await db.auditLog.count({ where: { action: "chore.create", entityId: chore.id } })).toBe(
      1,
    );
  });

  it("CHR-1: refuses a schedule outside the subset, an unknown assignee, and an id already used", async () => {
    expect(await (await add({ ...CATS, rrule: "FREQ=YEARLY" })).json()).toMatchObject({
      status: 422,
      code: "invalid_schedule",
    });
    expect(
      await (await add({ ...CATS, assigneeIds: ["0190f3a0-0000-7000-8000-0000000000ff"] })).json(),
    ).toMatchObject({ status: 422, code: "unknown_member" });
    expect((await add({ ...CATS, dueTimes: ["7:30"] })).status).toBe(400);
    const id = "0190f3a0-0000-7000-8000-0000000000c1";
    expect((await add({ ...CATS, id })).status).toBe(201);
    expect(await (await add({ ...CATS, id })).json()).toMatchObject({
      status: 409,
      code: "exists",
    });
  });

  it("CHR-1: keeps rotating assignees in order, and restarts the turns from today when they change", async () => {
    const created = choreSchema.parse(
      await (
        await add({
          title: "Bins out",
          rrule: "FREQ=WEEKLY;BYDAY=TH",
          startsOn: "2031-03-06",
          rotation: "round_robin",
          assigneeIds: [seed.ids.child, seed.ids.adult],
          points: 5,
          missedPolicy: "rollover",
        })
      ).json(),
    );
    expect(created.assigneeIds).toEqual([seed.ids.child, seed.ids.adult]);
    const startedOn = async () =>
      (await db.chore.findUniqueOrThrow({ where: { id: created.id } })).rotationStartedOn
        .toISOString()
        .slice(0, 10);
    expect(await startedOn()).toBe("2031-03-06");

    // A rename leaves the turns alone; new assignees restart them from the household's today.
    expect((await patch(created.id, { title: "Bins out, Thursday" })).status).toBe(200);
    expect(await startedOn()).toBe("2031-03-06");
    const changed = choreSchema.parse(
      await (await patch(created.id, { assigneeIds: [seed.ids.adult, seed.ids.child] })).json(),
    );
    expect(changed.assigneeIds).toEqual([seed.ids.adult, seed.ids.child]);
    const household = await db.household.findFirstOrThrow();
    expect(await startedOn()).toBe(
      nowInstant().toZonedDateTimeISO(household.timezone).toPlainDate().toString(),
    );
  });

  it("CHR-1: pauses a chore, keeps a medication off displays, and refuses a child's change", async () => {
    const [cats] = await chores();
    const id = cats?.id ?? "";
    expect(choreSchema.parse(await (await patch(id, { active: false })).json()).active).toBe(false);
    expect(
      choreSchema.parse(await (await patch(id, { showOnDisplay: false })).json()).showOnDisplay,
    ).toBe(false);
    // All chores on a display listed the ones kept off it too (#1353); a person still sees it.
    expect((await chores(seed.display)).map((chore) => chore.id)).not.toContain(id);
    expect((await chores()).map((chore) => chore.id)).toContain(id);
    expect((await patch(id, { title: "Mine" }, seed.child)).status).toBe(403);
    expect((await patch(id, {})).status).toBe(400);
  });

  it("CHR-1: deletes softly, for those who may delete records, and once", async () => {
    const [cats] = await chores();
    const id = cats?.id ?? "";
    expect((await remove(id, seed.child)).status).toBe(403);
    expect((await remove(id)).status).toBe(204);
    expect((await chores()).some((chore) => chore.id === id)).toBe(false);
    expect((await db.chore.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
    expect((await remove(id)).status).toBe(404);
    expect((await patch(id, { title: "Back" })).status).toBe(404);
  });
});
