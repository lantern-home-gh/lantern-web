// invites.int.test.ts: invites from the inbox into the Invited calendar, against a real Postgres: Google's and
// Outlook's requests, updates, and cancellations, and SEQUENCE's rules when mail comes late or twice.

// This is EML-3's acceptance test, with the fixtures in fixtures/README.md. Invites that change one occurrence of a
// series (an exception Outlook sends alone, an invite to one occurrence) are #1363's.

import { readFileSync } from "node:fs";
import { Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listHiddenEvents, listOccurrences, updateEvent } from "../calendar/events";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { applyInvite } from "./invites";
import { processMessage } from "./process";

const db = getDb();
const source = { uidValidity: 1n, uid: 1n };
let admin: Principal;
let jo: { id: string };

/**
 * A fixture's bytes, optionally under another Message-ID, as a copy of the same message delivered again.
 *
 * @param name - The file in fixtures/.
 * @param messageId - A Message-ID to put in place of the fixture's own.
 * @returns The message.
 */
function fixture(name: string, messageId?: string): Buffer {
  const raw = readFileSync(new URL(`fixtures/${name}`, import.meta.url));
  if (messageId === undefined) return raw;
  return Buffer.from(raw.toString("utf8").replace(/^Message-ID: .*$/m, `Message-ID: ${messageId}`));
}

/**
 * The invited event with a UID, deleted or not.
 *
 * @param uid - The UID.
 * @returns The row, with its calendar.
 */
async function invited(uid: string) {
  return db.event.findFirstOrThrow({
    where: { uid, recurrenceId: null },
    include: { calendar: true },
  });
}

/**
 * When each occurrence with a title starts, from November 2026 to the end of the year, as the calendar shows them.
 *
 * @param title - The events' title.
 * @returns The starts, in order, as UTC instants.
 */
async function startsOf(title: string): Promise<string[]> {
  const occurrences = await listOccurrences(db, admin, {
    start: Temporal.Instant.from("2026-11-01T00:00:00Z"),
    end: Temporal.Instant.from("2027-01-01T00:00:00Z"),
  });
  return occurrences
    .filter((occurrence) => occurrence.title === title)
    .map((occurrence) =>
      occurrence.when.allDay
        ? occurrence.when.startDate.toString()
        : occurrence.when.start.toString(),
    );
}

/**
 * A request for one occurrence of a series, sent without the series, as Outlook sends one.
 *
 * @param uid - The series' UID.
 * @param original - The occurrence's original start, on London's wall clock (`20261203T180000`).
 * @param start - When it starts now, likewise; it lasts an hour.
 * @param sequence - Its SEQUENCE.
 * @param method - REQUEST, or CANCEL to cancel it.
 * @returns The iCalendar object.
 */
function oneOccurrence(
  uid: string,
  original: string,
  start: string,
  sequence: number,
  method = "REQUEST",
): string {
  const hour = Number(start.slice(9, 11)) + 1;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//EN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `SEQUENCE:${String(sequence)}`,
    "DTSTAMP:20261024T100000Z",
    `RECURRENCE-ID;TZID=Europe/London:${original}`,
    `DTSTART;TZID=Europe/London:${start}`,
    `DTEND;TZID=Europe/London:${start.slice(0, 9)}${String(hour).padStart(2, "0")}0000`,
    `SUMMARY:${uid}`,
    ...(method === "CANCEL" ? ["STATUS:CANCELLED"] : []),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/**
 * The log's last row.
 *
 * @returns Its status and actions.
 */
async function lastLogged() {
  return db.inboxMessage.findFirstOrThrow({
    orderBy: { id: "desc" },
    select: { status: true, actions: true },
  });
}

const GOOGLE = "7kq2m4v9c1h8n3b6x0z5w2r4t8@google.com";
const OUTLOOK =
  "040000008200E00074C5B7101A82E00800000000B0C1D2E3F4A5DC01000000000000000010000000A1B2C3D4E5F60718293A4B5C6D7E8F90";

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  await db.inboxMailbox.create({
    data: {
      host: "imap.example.com",
      port: 993,
      security: "tls",
      username: "family@example.com",
      passwordEncrypted: "v1.not-used-here",
      extraSenders: ["jo.parker@gmail.com", "p.patel@school.example.org"],
      uidValidity: 1n,
      lastUid: 0n,
    },
  });
});

beforeEach(async () => {
  await db.inboxMessage.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("invites from Google Calendar", () => {
  it("EML-3: a request creates the event in the Invited calendar, made with it", async () => {
    await processMessage(db, fixture("google-request.eml"), source);
    const event = await invited(GOOGLE);
    expect(event).toMatchObject({
      title: "Ella's swimming party",
      location: "Riverside Leisure Centre",
      source: "email",
      sequence: 0,
      deletedAt: null,
      calendar: { kind: "invited", name: "Invited" },
    });
    // 10:00 in London, which is on GMT in November.
    expect(event.startAt?.toISOString()).toBe("2026-11-07T10:00:00.000Z");
    // The same invite as text/calendar and as invite.ics is applied once.
    expect(await lastLogged()).toEqual({
      status: "invite",
      actions: [
        { kind: "invite", outcome: "created", uid: GOOGLE, title: "Ella's swimming party" },
      ],
    });
  });

  it("EML-3: a request with a higher SEQUENCE updates it, and the older one arriving late changes nothing", async () => {
    await processMessage(db, fixture("google-update.eml"), source);
    expect((await invited(GOOGLE)).startAt?.toISOString()).toBe("2026-11-07T14:00:00.000Z");
    expect((await lastLogged()).actions).toMatchObject([{ outcome: "updated" }]);
    await processMessage(
      db,
      fixture("google-request.eml", "<google-request-again@google.com>"),
      source,
    );
    expect((await lastLogged()).actions).toMatchObject([{ outcome: "unchanged" }]);
    expect(await invited(GOOGLE)).toMatchObject({ sequence: 1 });
  });

  it("EML-3: a cancellation removes it, and an earlier update arriving late doesn't bring it back", async () => {
    await processMessage(db, fixture("google-cancel.eml"), source);
    expect((await invited(GOOGLE)).deletedAt).not.toBeNull();
    expect(await lastLogged()).toMatchObject({
      status: "invite",
      actions: [{ outcome: "cancelled" }],
    });
    await processMessage(
      db,
      fixture("google-update.eml", "<google-update-again@google.com>"),
      source,
    );
    expect((await invited(GOOGLE)).deletedAt).not.toBeNull();
  });
});

describe("invites from Outlook", () => {
  // Outlook's times are in a Windows zone its own VTIMEZONE defines, which Lantern reads as feeds' are (CAL-6).
  it("EML-3: a request creates the event, its Windows zone read from its VTIMEZONE", async () => {
    await processMessage(db, fixture("outlook-request.eml"), source);
    const event = await invited(OUTLOOK);
    expect(event).toMatchObject({
      title: "Year 4 trip to the museum",
      location: "Natural History Museum",
      deletedAt: null,
    });
    expect(event.startAt?.toISOString()).toBe("2026-11-12T09:00:00.000Z");
    expect(event.endAt?.toISOString()).toBe("2026-11-12T15:30:00.000Z");
  });

  it("EML-3: an update moves it, and a cancellation removes it", async () => {
    await processMessage(db, fixture("outlook-update.eml"), source);
    expect((await invited(OUTLOOK)).startAt?.toISOString()).toBe("2026-11-13T09:00:00.000Z");
    await processMessage(db, fixture("outlook-cancel.eml"), source);
    expect((await invited(OUTLOOK)).deletedAt).not.toBeNull();
  });
});

describe("invites that change one occurrence of a series", () => {
  const SWIM =
    "040000008200E00074C5B7101A82E00800000000C0D1E2F3A4B5DC01000000000000000010000000B1C2D3E4F5A60718293A4B5C6D7E8F91";
  const EVENING =
    "040000008200E00074C5B7101A82E00800000000D0E1F2A3B4C5DC01000000000000000010000000C1D2E3F4A5B60718293A4B5C6D7E8F92";
  const WEEKLY = [
    "2026-11-05T16:00:00Z",
    "2026-11-12T16:00:00Z",
    "2026-11-19T16:00:00Z",
    "2026-11-26T16:00:00Z",
    "2026-12-03T16:00:00Z",
    "2026-12-10T16:00:00Z",
  ];

  // The exception's SEQUENCE is above the series', which used to overwrite the series with the one moved occurrence.
  it("EML-3: an exception Outlook sends alone moves its occurrence and keeps the series", async () => {
    await processMessage(db, fixture("outlook-series.eml"), source);
    expect(await startsOf("Year 4 swimming lessons")).toEqual(WEEKLY);

    await processMessage(db, fixture("outlook-exception.eml"), source);
    expect((await lastLogged()).actions).toEqual([
      { kind: "invite", outcome: "created", uid: SWIM, title: "Year 4 swimming lessons" },
    ]);
    const series = await invited(SWIM);
    expect(series).toMatchObject({ sequence: 0, deletedAt: null });
    expect(series.rrule).toContain("FREQ=WEEKLY");
    expect(series.startAt?.toISOString()).toBe("2026-11-05T16:00:00.000Z");
    const moved = await db.event.findFirstOrThrow({
      where: { uid: SWIM, recurrenceId: { not: null } },
    });
    // Keyed by the original start, as the series' own keys are; the 19th's 16:00 is now 17:00.
    expect(moved.recurrenceId).toBe("2026-11-19T16:00:00Z");
    expect(moved.startAt?.toISOString()).toBe("2026-11-19T17:00:00.000Z");
    expect(await startsOf("Year 4 swimming lessons")).toEqual(
      WEEKLY.with(2, "2026-11-19T17:00:00Z"),
    );

    await processMessage(
      db,
      fixture("outlook-exception.eml", "<outlook-exception-again@outlook.com>"),
      source,
    );
    expect((await lastLogged()).actions).toMatchObject([{ outcome: "unchanged" }]);
  });

  it("EML-3: an invite to one occurrence alone shows it, and its cancellation removes it", async () => {
    await processMessage(db, fixture("outlook-occurrence.eml"), source);
    expect(await startsOf("Parents' evening")).toEqual(["2026-11-26T18:00:00Z"]);
    expect(await db.event.findFirstOrThrow({ where: { uid: EVENING } })).toMatchObject({
      recurrenceId: "2026-11-26T18:00:00Z",
      rrule: null,
    });

    await processMessage(db, fixture("outlook-occurrence-cancel.eml"), source);
    expect(await lastLogged()).toEqual({
      status: "invite",
      actions: [{ kind: "invite", outcome: "cancelled", uid: EVENING, title: "Parents' evening" }],
    });
    expect(await startsOf("Parents' evening")).toEqual([]);
  });

  it("EML-3: a lone occurrence moved and then cancelled is removed, matched by its original start", async () => {
    const uid = "recital@example.org";
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261203T180000", "20261203T180000", 0)),
    );
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261203T180000", "20261203T190000", 1)),
    );
    expect(await startsOf(uid)).toEqual(["2026-12-03T19:00:00Z"]);
    const actions = await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261203T180000", "20261203T190000", 2, "CANCEL")),
    );
    expect(actions).toMatchObject([{ outcome: "cancelled" }]);
    expect(await startsOf(uid)).toEqual([]);
  });

  it("EML-3: a lone occurrence can be given members and hidden, and is listed to show again", async () => {
    const uid = "concert@example.org";
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261210T180000", "20261210T180000", 0)),
    );
    const row = await db.event.findFirstOrThrow({ where: { uid } });
    expect((await updateEvent(db, admin, row.id, { memberIds: [jo.id] })).memberIds).toEqual([
      jo.id,
    ]);
    await updateEvent(db, admin, row.id, { hidden: true });
    expect(await startsOf(uid)).toEqual([]);
    expect((await listHiddenEvents(db, admin, row.calendarId)).map((event) => event.id)).toEqual([
      row.id,
    ]);
    await updateEvent(db, admin, row.id, { hidden: false });
    expect(await startsOf(uid)).toEqual(["2026-12-10T18:00:00Z"]);
  });

  // Rows Lantern stored before #1363 kept a lone occurrence as a single event, whose EXDATEs nothing reads.
  it("EML-3: a single event stored for one occurrence is taken over by its update and removed by its cancellation", async () => {
    const uid = "nativity@example.org";
    const single = oneOccurrence(uid, "20261216T140000", "20261216T140000", 0).replace(
      /^RECURRENCE-ID.*\r\n/m,
      "",
    );
    await db.$transaction((tx) => applyInvite(tx, single));
    const before = await invited(uid);
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261216T140000", "20261216T150000", 1)),
    );
    const after = await db.event.findFirstOrThrow({ where: { uid } });
    expect(after).toMatchObject({ id: before.id, recurrenceId: "2026-12-16T14:00:00Z" });
    expect(await startsOf(uid)).toEqual(["2026-12-16T15:00:00Z"]);

    const other = "carols@example.org";
    await db.$transaction((tx) =>
      applyInvite(
        tx,
        oneOccurrence(other, "20261217T140000", "20261217T140000", 0).replace(
          /^RECURRENCE-ID.*\r\n/m,
          "",
        ),
      ),
    );
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(other, "20261217T140000", "20261217T140000", 1, "CANCEL")),
    );
    expect(await startsOf(other)).toEqual([]);
  });

  it("EML-3: an exception arriving after its series or occurrence was cancelled doesn't bring it back", async () => {
    const uid = "drama@example.org";
    const series = oneOccurrence(uid, "20261102T160000", "20261102T160000", 0).replace(
      /^RECURRENCE-ID.*\r\n/m,
      "RRULE:FREQ=WEEKLY;COUNT=4\r\n",
    );
    await db.$transaction((tx) => applyInvite(tx, series));
    // The 9th is cancelled, then its move, sent earlier, arrives.
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261109T160000", "20261109T160000", 2, "CANCEL")),
    );
    const late = await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261109T160000", "20261109T170000", 1)),
    );
    expect(late).toMatchObject([{ outcome: "unchanged" }]);
    expect(await startsOf(uid)).toEqual([
      "2026-11-02T16:00:00Z",
      "2026-11-16T16:00:00Z",
      "2026-11-23T16:00:00Z",
    ]);
    // The whole series is cancelled, then a move of another occurrence, sent earlier, arrives.
    await db.$transaction((tx) =>
      applyInvite(
        tx,
        series.replace("METHOD:REQUEST", "METHOD:CANCEL").replace("SEQUENCE:0", "SEQUENCE:3"),
      ),
    );
    await db.$transaction((tx) =>
      applyInvite(tx, oneOccurrence(uid, "20261116T160000", "20261116T170000", 2)),
    );
    expect(await startsOf(uid)).toEqual([]);
  });
});

describe("applyInvite", () => {
  const SERIES = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//EN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    "UID:club@example.org",
    "SEQUENCE:0",
    "DTSTAMP:20261024T100000Z",
    "DTSTART;TZID=Europe/London:20261104T160000",
    "DTEND;TZID=Europe/London:20261104T170000",
    "RRULE:FREQ=WEEKLY;COUNT=4",
    "SUMMARY:Chess club",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  it("EML-3: a cancellation of one occurrence leaves the rest of the series", async () => {
    await db.$transaction((tx) => applyInvite(tx, SERIES));
    const cancel = SERIES.replace("METHOD:REQUEST", "METHOD:CANCEL").replace(
      "SEQUENCE:0",
      "RECURRENCE-ID;TZID=Europe/London:20261111T160000\r\nSEQUENCE:1",
    );
    const actions = await db.$transaction((tx) => applyInvite(tx, cancel));
    expect(actions).toEqual([
      { kind: "invite", outcome: "cancelled", uid: "club@example.org", title: "Chess club" },
    ]);
    const series = await invited("club@example.org");
    expect(series.deletedAt).toBeNull();
    expect(series.exdates).toEqual(["2026-11-11T16:00:00Z"]);
  });

  // Giving an invited event members or hiding it once raised its stored sequence, which is the organizer's, so their
  // next update, one SEQUENCE higher than the original, looked no newer and was dropped (#1443).
  it("EML-3: an invited event given members and hidden still takes the organizer's next update", async () => {
    const request = SERIES.replace("UID:club@example.org", "UID:recital@example.org")
      .replace("RRULE:FREQ=WEEKLY;COUNT=4\r\n", "")
      .replace("SUMMARY:Chess club", "SUMMARY:Recital");
    await db.$transaction((tx) => applyInvite(tx, request));
    const row = await invited("recital@example.org");
    await updateEvent(db, admin, row.id, { memberIds: [jo.id] });
    await updateEvent(db, admin, row.id, { hidden: true });
    await updateEvent(db, admin, row.id, { hidden: false });
    expect(await invited("recital@example.org")).toMatchObject({ sequence: 0 });
    const update = request
      .replace("SEQUENCE:0", "SEQUENCE:1")
      .replace("SUMMARY:Recital", "SUMMARY:Recital (moved)")
      .replaceAll("20261104T1", "20261105T1");
    const actions = await db.$transaction((tx) => applyInvite(tx, update));
    expect(actions).toMatchObject([{ outcome: "updated", title: "Recital (moved)" }]);
    expect(await invited("recital@example.org")).toMatchObject({
      title: "Recital (moved)",
      sequence: 1,
    });
    // Who it's for is Lantern's own and survives the update (CAL-7).
    const occurrences = await listOccurrences(db, admin, {
      start: Temporal.Instant.from("2026-11-01T00:00:00Z"),
      end: Temporal.Instant.from("2027-01-01T00:00:00Z"),
    });
    expect(
      occurrences
        .filter((occurrence) => occurrence.title === "Recital (moved)")
        .map((occurrence) => occurrence.memberIds),
    ).toEqual([[jo.id]]);
    expect(await startsOf("Recital (moved)")).toEqual(["2026-11-05T16:00:00Z"]);
  });

  it("EML-3: a cancellation of an event Lantern doesn't have changes nothing", async () => {
    const cancel = SERIES.replace("METHOD:REQUEST", "METHOD:CANCEL").replace(
      "UID:club@example.org",
      "UID:never-seen@example.org",
    );
    const actions = await db.$transaction((tx) => applyInvite(tx, cancel));
    expect(actions).toEqual([
      { kind: "invite", outcome: "unknown", uid: "never-seen@example.org", title: "" },
    ]);
  });

  it("EML-3: a reply, or any method but a request or a cancellation, is only logged", async () => {
    const reply = SERIES.replace("METHOD:REQUEST", "METHOD:REPLY");
    expect(await db.$transaction((tx) => applyInvite(tx, reply))).toEqual([
      { kind: "calendar", method: "REPLY" },
    ]);
  });
});
