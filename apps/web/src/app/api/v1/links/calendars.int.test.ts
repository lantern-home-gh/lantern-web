// calendars.int.test.ts: sharing a calendar between two linked households, both in one database: a recurring event
// with an exception pushed whole, a change following, the copy read only, and unsharing, deleting, and unlinking.

// As in links.int.test.ts, B's requests to A, and A's pushes to B, go straight to the other side's route handlers. A
// push that goes through, or changes the share's error, announces the link.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import {
  acceptLinkInvitation,
  createEvent,
  deleteCalendar,
  ForbiddenError,
  getDb,
  listLinks,
  removeLink,
  sendDueShares,
  shareCalendar,
  unshareCalendar,
  updateEvent,
} from "@app/core";
import { Temporal, linkInvitationResponseSchema, nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, settleNotices, type EventSeed } from "../events/test-support";
import { POST as ACCEPT } from "./accept/route";
import { POST as PUSH } from "./calendars/route";
import { POST as REMOVE } from "./calendars/remove/route";
import { POST as INVITE } from "./invitations/route";
import { POST as UNLINK } from "./unlink/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let familyId = "";
let schoolId = "";
/** A's id for the link, the side that shares. */
let sharing = "";

/**
 * The network between the two sides: a request goes to the other household's route handler.
 *
 * @param input - The address.
 * @param init - The request.
 * @returns The handler's answer.
 * @throws Error for a path the test doesn't route.
 */
const network: typeof fetch = (input, init) => {
  const request = new Request(input, init);
  const handlers: Record<string, typeof ACCEPT> = {
    "/api/v1/links/accept": ACCEPT,
    "/api/v1/links/calendars": PUSH,
    "/api/v1/links/calendars/remove": REMOVE,
    "/api/v1/links/unlink": UNLINK,
  };
  const handler = handlers[new URL(request.url).pathname];
  if (handler === undefined) throw new Error(`No route for ${request.url}`);
  return handler(request, { params: Promise.resolve({}) });
};

/**
 * How many live copies the other household keeps of one of A's calendars.
 *
 * @param calendarId - A's id for the calendar.
 * @returns The count.
 */
const copies = (calendarId: string) =>
  db.calendar.count({ where: { kind: "linked", linkedRemoteId: calendarId, deletedAt: null } });

/**
 * A local calendar at A, shared with B.
 *
 * @param name - Its name.
 * @returns Its id.
 */
async function sharedCalendar(name: string): Promise<string> {
  const { id } = await db.calendar.create({ data: { name, color: "coral", kind: "local" } });
  await shareCalendar(db, seed.admin, sharing, id);
  return id;
}

beforeAll(async () => {
  seed = await seedCalendar();
  familyId = (
    await db.calendar.create({
      data: { name: "Family", color: "teal", kind: "local", sortOrder: 9 },
    })
  ).id;
  schoolId = (
    await db.calendar.create({
      data: { name: "School", color: "sky", kind: "local", sortOrder: 10 },
    })
  ).id;
  const invited = await call(INVITE, "POST", "/api/v1/links/invitations", {
    principal: seed.admin,
  });
  const { code } = linkInvitationResponseSchema.parse(await invited.json());
  await acceptLinkInvitation(db, seed.admin, code, { fetch: network, address: "http://b.local" });
  // The handshake made A's row first; its peer is B, at the address B gave.
  sharing = (await db.link.findFirstOrThrow({ where: { peerAddress: "http://b.local" } })).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("sharing a calendar with a linked household", () => {
  it("LNK-2: pushes a recurring event and its exception whole, kept read only in a linked calendar", async () => {
    // Tuesdays at 18:00 London, four weeks, the third moved half an hour earlier.
    const swimming = await createEvent(db, seed.admin, {
      calendarId: familyId,
      title: "Swimming",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2032-03-09T18:00:00Z"),
        end: Temporal.Instant.from("2032-03-09T19:00:00Z"),
        tzid: "Europe/London",
      },
      rrule: "FREQ=WEEKLY;COUNT=4",
    });
    await updateEvent(
      db,
      seed.admin,
      swimming.id,
      {
        when: {
          allDay: false,
          start: Temporal.Instant.from("2032-03-23T17:30:00Z"),
          end: Temporal.Instant.from("2032-03-23T18:30:00Z"),
          tzid: "Europe/London",
        },
      },
      { scope: "this", instance: "2032-03-23T18:00:00Z" },
    );
    await shareCalendar(db, seed.admin, sharing, familyId);
    // Repeatable.
    await shareCalendar(db, seed.admin, sharing, familyId);
    await shareCalendar(db, seed.admin, sharing, schoolId);
    expect(await sendDueShares(db, { fetch: network })).toMatchObject({ sent: 2, failed: 0 });
    const family = await db.calendar.findFirst({
      where: { kind: "linked", linkedRemoteId: familyId, deletedAt: null },
      include: {
        events: {
          where: { deletedAt: null },
          orderBy: { recurrenceId: { sort: "asc", nulls: "first" } },
        },
      },
    });
    expect(family?.name).toMatch(/'s Family$/);
    // The series and its override, as stored at A.
    expect(family?.events.map((event) => [event.title, event.rrule, event.recurrenceId])).toEqual([
      ["Swimming", "FREQ=WEEKLY;COUNT=4", null],
      ["Swimming", null, "2032-03-23T18:00:00Z"],
    ]);
    expect(family?.events.every((event) => event.source === "linked")).toBe(true);
    // A copy is the other household's to change, but for who it's for here.
    await expect(
      updateEvent(db, seed.admin, family?.events[0]?.id ?? "", { title: "Diving" }),
    ).rejects.toMatchObject({ code: "read_only_event" });
  });

  it("LNK-2: a change to the shared calendar is pushed at the next minute, and nothing when nothing changed", async () => {
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 0, failed: 0 });
    const master = await db.event.findFirstOrThrow({
      where: { calendarId: familyId, recurrenceId: null },
    });
    await updateEvent(db, seed.admin, master.id, { title: "Swimming lessons" });
    expect(await sendDueShares(db, { fetch: network })).toMatchObject({ sent: 1 });
    const kept = await db.event.findFirstOrThrow({
      where: {
        source: "linked",
        recurrenceId: null,
        deletedAt: null,
        calendar: { linkedRemoteId: familyId },
      },
    });
    expect(kept.title).toBe("Swimming lessons");
  });

  // #1757: what's shared goes to the other household for good, so no display shares, even with an admin's PIN.
  it("refuses a display to share a calendar, even with an admin's PIN", async () => {
    const swim = await db.calendar.create({ data: { name: "Swim club", color: "sky" } });
    await expect(shareCalendar(db, seed.elevatedAdmin, sharing, swim.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await db.linkShare.count({ where: { calendarId: swim.id } })).toBe(0);
  });

  it("LNK-2: refuses to share a calendar that isn't local", async () => {
    const holiday = await db.calendar.create({
      data: { name: "Holidays", color: "sky", kind: "holiday", holidayCountry: "GB" },
    });
    await expect(shareCalendar(db, seed.admin, sharing, holiday.id)).rejects.toMatchObject({
      code: "not_shareable",
    });
  });

  // The senders wrote the link's last contact and the share's error with no notice, so Settings → Linked households
  // kept showing a failure that had passed, or missed one starting (#1343).
  it("LNK-2: a push announces the link when it goes through or its error changes, and not while it keeps failing", async () => {
    const swim = await db.calendar.create({
      data: { name: "Swim club", color: "mint", kind: "local", sortOrder: 13 },
    });
    await shareCalendar(db, seed.admin, sharing, swim.id);
    const linkNotices = () =>
      seed.notices.filter(
        (notice) => notice.entities.includes("link") && notice.ids?.includes(sharing) === true,
      ).length;
    const due = () =>
      db.linkShare.updateMany({
        where: { calendarId: swim.id },
        data: { nextSendAt: new Date(0) },
      });
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    await settleNotices(seed);
    const before = linkNotices();

    expect(await sendDueShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    await settleNotices(seed);
    expect(linkNotices()).toBe(before + 1);
    await due();
    expect(await sendDueShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    await settleNotices(seed);
    expect(linkNotices()).toBe(before + 1);

    await due();
    const back = nowInstant();
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    await settleNotices(seed);
    expect(linkNotices()).toBe(before + 2);
    const link = await db.link.findUniqueOrThrow({ where: { id: sharing } });
    expect(link.lastContactAt?.getTime()).toBeGreaterThanOrEqual(back.epochMilliseconds);
    expect(await db.linkShare.findFirstOrThrow({ where: { calendarId: swim.id } })).toMatchObject({
      failures: 0,
      errorCode: null,
    });
    // The copy goes again, so the tests after this one count only theirs.
    await unshareCalendar(db, seed.admin, sharing, swim.id);
    await sendDueShares(db, { fetch: network });
    expect(await copies(swim.id)).toBe(0);
  });

  // A deleted calendar's share was left behind, and the worker skipped deleted calendars, so the copy stayed for good.
  it("LNK-2: deleting a shared calendar removes the copy, retrying while the other household is down", async () => {
    const clubs = await db.calendar.create({
      data: { name: "Clubs", color: "lavender", kind: "local", sortOrder: 11 },
    });
    await createEvent(db, seed.admin, {
      calendarId: clubs.id,
      title: "Chess club",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2032-03-10T16:00:00Z"),
        end: Temporal.Instant.from("2032-03-10T17:00:00Z"),
        tzid: "Europe/London",
      },
    });
    await shareCalendar(db, seed.admin, sharing, clubs.id);
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copies(clubs.id)).toBe(1);

    await deleteCalendar(db, seed.admin, clubs.id);
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    expect(await sendDueShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    // Kept, so the removal is tried again once its backoff is over, and not before.
    expect(await db.linkShare.count({ where: { calendarId: clubs.id } })).toBe(1);
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 0, failed: 0 });
    expect(await copies(clubs.id)).toBe(1);

    await db.linkShare.updateMany({
      where: { calendarId: clubs.id },
      data: { nextSendAt: new Date(0) },
    });
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copies(clubs.id)).toBe(0);
    expect(
      await db.event.count({
        where: { source: "linked", deletedAt: null, calendar: { linkedRemoteId: clubs.id } },
      }),
    ).toBe(0);
    expect(await db.linkShare.count({ where: { calendarId: clubs.id } })).toBe(0);
  });

  // Nothing is sent from the unshare itself, so its removal can't reach B before a push already on its way, which would
  // then make a new copy there. One whose turn comes after it was stopped isn't pushed at all.
  it("LNK-2: unsharing while a push is on its way leaves no copy", async () => {
    const first = await sharedCalendar("Winter");
    const second = await sharedCalendar("Spring");
    let pushes = 0;
    const racing: typeof fetch = async (input, init) => {
      if (new URL(new Request(input).url).pathname === "/api/v1/links/calendars") {
        pushes += 1;
        await unshareCalendar(db, seed.admin, sharing, first);
        await unshareCalendar(db, seed.admin, sharing, second);
      }
      return network(input, init);
    };
    expect(await sendDueShares(db, { fetch: racing })).toEqual({ sent: 2, failed: 0 });
    expect(pushes).toBe(1);
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect([await copies(first), await copies(second)]).toEqual([0, 0]);
    expect(await db.linkShare.count({ where: { calendarId: { in: [first, second] } } })).toBe(0);
  });

  // The removal was sent once and lost while B was off, so B kept its copy for good (#2193).
  it("LNK-2: unsharing while the other household is down is told to it once it's back", async () => {
    const id = await sharedCalendar("Ski trip");
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    const shared = async () =>
      (await listLinks(db, seed.admin)).find((link) => link.id === sharing)?.sharedCalendarIds;
    expect(await shared()).toContain(id);

    await unshareCalendar(db, seed.admin, sharing, id);
    expect(await shared()).not.toContain(id);
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    expect(await sendDueShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    expect(await shared()).not.toContain(id);
    // Not before its wait is over.
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 0, failed: 0 });
    expect(await copies(id)).toBe(1);
    const due = () =>
      db.linkShare.updateMany({ where: { calendarId: id }, data: { nextSendAt: new Date(0) } });
    await due();
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copies(id)).toBe(0);
    expect(await db.linkShare.count({ where: { calendarId: id } })).toBe(0);
  });

  it("LNK-2: sharing again before the other household has heard keeps it shared", async () => {
    const id = await sharedCalendar("Ski club");
    const copy = () =>
      db.calendar.findFirst({
        where: { linkedRemoteId: id, deletedAt: null },
        select: { id: true },
      });
    await sendDueShares(db, { fetch: network });
    const before = await copy();
    expect(before).not.toBeNull();
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    await unshareCalendar(db, seed.admin, sharing, id);
    await sendDueShares(db, { fetch: down });
    await shareCalendar(db, seed.admin, sharing, id);
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    // Never removed there: the same copy, pushed again.
    expect(await copy()).toEqual(before);

    // Shared again while the removal is on its way: that ends first, and the next push makes the copy again.
    await unshareCalendar(db, seed.admin, sharing, id);
    const racing: typeof fetch = async (input, init) => {
      await shareCalendar(db, seed.admin, sharing, id);
      return network(input, init);
    };
    expect(await sendDueShares(db, { fetch: racing })).toEqual({ sent: 1, failed: 0 });
    expect(await copy()).toBeNull();
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copy()).not.toBeNull();
    await unshareCalendar(db, seed.admin, sharing, id);
    await sendDueShares(db, { fetch: network });
    expect(await copies(id)).toBe(0);
  });

  it("LNK-2: unsharing removes the copy, and unlinking removes every copy the link kept", async () => {
    await unshareCalendar(db, seed.admin, sharing, familyId);
    expect(await sendDueShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(
      await db.calendar.count({
        where: { kind: "linked", linkedRemoteId: familyId, deletedAt: null },
      }),
    ).toBe(0);
    expect(
      await db.event.count({
        where: { source: "linked", deletedAt: null, calendar: { linkedRemoteId: familyId } },
      }),
    ).toBe(0);
    // The other shared calendar's copy goes with the link.
    expect(await db.calendar.count({ where: { kind: "linked", deletedAt: null } })).toBe(1);
    await removeLink(db, seed.admin, sharing, { fetch: network, now: nowInstant() });
    expect(await db.calendar.count({ where: { kind: "linked", deletedAt: null } })).toBe(0);
    expect(await db.link.count()).toBe(0);
  });
});
