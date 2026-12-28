// send.int.test.ts: the outbox and the send-reports job against a fake Umami and a fake GlitchTip: the agreed mapping,
// the envelopes, the backoff, the caps, the setting emptying the outbox, Free, an unanswered household, and the limit.

// TEL-3 (#1873, SPEC Section 6.21).

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { type ClientReport, nowInstant, Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import type { Principal } from "../principal";
import { keepClientReports, OUTBOX_MAX_REPORTS, recordServerError, trimOutbox } from "./outbox";
import { reportPersonId } from "./report-ids";
import { sendDueReports } from "./send";
import { serveReportsFake, type ReportsFake } from "./test-support";

const db = getDb();
let umami: ReportsFake;
let glitchtip: ReportsFake;

const jo: Principal = { kind: "user", userId: "user-jo", memberId: null, role: null };
const display: Principal = { kind: "device", deviceId: "device-1", permissions: {} as never };
const AT = Temporal.Instant.from("2026-11-18T20:00:00Z");

/** A screen, an event, and an error, as the app would send them. */
const batch: ClientReport[] = [
  { kind: "screen", route: "/app/lists/:id", at: AT, surface: "app", browser: "safari", os: "ios" },
  {
    kind: "event",
    event: { name: "chore.completed", fields: { from: "home", approval: false } },
    route: "/app",
    at: AT,
    surface: "app",
    browser: "safari",
    os: "ios",
  },
  {
    kind: "error",
    name: "TypeError",
    message: "Cannot read <text> of undefined",
    frames: [{ file: "/_next/static/chunks/app.js", function: "load", line: 1, column: 20 }],
    route: "/app/lists/:id",
    at: AT,
    surface: "app",
    browser: "safari",
    os: "ios",
  },
];

/**
 * Sets the household's answer.
 *
 * @param on - Send reports, or not.
 * @param answered - Whether an admin has answered.
 */
async function answer(on: boolean, answered = true): Promise<void> {
  await db.household.updateMany({
    data: { reportsOn: on, reportsAnsweredAt: answered ? new Date() : null },
  });
}

/** A limiter that never refuses, so the tests' many batches aren't limited. */
const open = new AttemptLimiter(1_000_000, 300);

beforeAll(async () => {
  umami = await serveReportsFake();
  glitchtip = await serveReportsFake();
  process.env.APP_TELEMETRY_URL = umami.origin;
  process.env.APP_TELEMETRY_SITE = "site-1";
  process.env.APP_TELEMETRY_DSN = `http://publickey@${glitchtip.origin.slice("http://".length)}/7`;
  await db.household.create({
    data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
  });
});

beforeEach(async () => {
  delete process.env.APP_PLAN;
  umami.requests.length = 0;
  glitchtip.requests.length = 0;
  umami.answer(200);
  glitchtip.answer(200);
  await db.reportOutbox.deleteMany({});
  await db.reportSender.deleteMany({});
  await answer(true);
});

afterAll(async () => {
  await umami.close();
  await glitchtip.close();
  await db.$disconnect();
});

describe("the outbox", () => {
  it("TEL-3: keeps nothing from an unanswered household, but keeps Free's, always on", async () => {
    await answer(true, false);
    expect(await keepClientReports(db, jo, batch, { limiter: open })).toBe(0);
    process.env.APP_PLAN = "free";
    expect(await keepClientReports(db, jo, batch, { limiter: open })).toBe(3);
    // Off on Full, then on Free: the stored choice doesn't stop Free.
    await answer(false);
    expect(await keepClientReports(db, jo, batch, { limiter: open })).toBe(3);
    expect(await db.reportOutbox.count()).toBe(6);
  });

  it("TEL-3: keeps nothing while APP_TELEMETRY_URL is empty", async () => {
    process.env.APP_TELEMETRY_URL = "";
    try {
      expect(await keepClientReports(db, jo, batch, { limiter: open })).toBe(0);
      expect(await recordServerError(() => db, new Error("boom"), "send-push")).toBe(false);
    } finally {
      process.env.APP_TELEMETRY_URL = umami.origin;
    }
  });

  it("TEL-3: refuses a person's batches past the limit", async () => {
    const limiter = new AttemptLimiter(2, 300);
    await keepClientReports(db, jo, batch, { limiter });
    await keepClientReports(db, jo, batch, { limiter });
    await expect(keepClientReports(db, jo, batch, { limiter })).rejects.toMatchObject({
      code: "rate_limited",
    });
    // Another person isn't held up.
    expect(await keepClientReports(db, display, batch, { limiter })).toBe(3);
  });

  it("TEL-3: keeps at most 7 days and 10,000 reports, the oldest dropped", async () => {
    const now = nowInstant();
    await db.reportOutbox.createMany({
      data: Array.from({ length: OUTBOX_MAX_REPORTS + 5 }, (_, index) => ({
        kind: "usage",
        body: { index },
        createdAt: fromInstant(index < 3 ? now.subtract({ hours: 7 * 24 + 1 }) : now),
      })),
    });
    await trimOutbox(db, now);
    expect(await db.reportOutbox.count()).toBe(OUTBOX_MAX_REPORTS);
    const oldest = await db.reportOutbox.findFirstOrThrow({ orderBy: { id: "asc" } });
    expect(oldest.body).toEqual({ index: 5 });
  });

  it("TEL-3: records the server's own error scrubbed, with its frames and where, and no person", async () => {
    const error = new Error("Lost 'Marmalade list' for jo@example.com after 42 tries");
    expect(await recordServerError(() => db, error, "/api/v1/lists/:id")).toBe(true);
    const row = await db.reportOutbox.findFirstOrThrow();
    expect(row.kind).toBe("error");
    expect(row.body).toMatchObject({
      report: {
        surface: "server",
        name: "Error",
        message: "Lost <text> for <email> after <n> tries",
        where: "/api/v1/lists/:id",
      },
      context: { person: null, plan: "self", language: "en-GB" },
    });
    expect((row.body as { report: { frames: unknown[] } }).report.frames.length).toBeGreaterThan(0);
  });
});

describe("the send-reports job", () => {
  it("TEL-3: sends usage to Umami as agreed, one identify per person, and empties what it sent", async () => {
    await keepClientReports(db, jo, batch, { limiter: open });
    expect(await sendDueReports(db)).toBe("sent");
    expect(umami.requests).toHaveLength(1);
    const [request] = umami.requests;
    expect(request?.path).toBe("/api/batch");
    expect(request?.headers["user-agent"]).toMatch(/iPhone.*Version\/18\.0 Mobile Safari/u);
    const items = JSON.parse(request?.body ?? "[]") as {
      type: string;
      payload: Record<string, unknown>;
    }[];
    const id = reportPersonId("user-jo").slice(0, 50);
    const household = await db.household.findFirstOrThrow({ select: { reportId: true } });
    expect(items).toEqual([
      {
        type: "identify",
        payload: expect.objectContaining({
          website: "site-1",
          hostname: "app",
          id,
          data: { household: household.reportId, version: "dev", plan: "self", language: "en-GB" },
        }) as unknown,
      },
      {
        type: "event",
        payload: expect.objectContaining({ hostname: "app", url: "/app/lists/:id", id }) as unknown,
      },
      {
        type: "event",
        payload: expect.objectContaining({
          url: "/app",
          name: "chore.completed",
          data: { from: "home", approval: false },
        }) as unknown,
      },
    ]);
    expect(items[1]?.payload).not.toHaveProperty("name");
    expect(await db.reportOutbox.count()).toBe(0);
  });

  it("TEL-3: sends errors to GlitchTip as Sentry envelopes, with the hashed person and no IP", async () => {
    await keepClientReports(db, jo, batch, { limiter: open });
    await sendDueReports(db);
    expect(glitchtip.requests).toHaveLength(1);
    const [request] = glitchtip.requests;
    expect(request?.path).toBe("/api/7/envelope/");
    expect(request?.headers["x-sentry-auth"]).toContain("sentry_key=publickey");
    const [header, item, event] = (request?.body ?? "")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(item).toEqual({ type: "event" });
    expect(header?.event_id).toBe(event?.event_id);
    expect(event).toMatchObject({
      platform: "javascript",
      release: "dev",
      transaction: "/app/lists/:id",
      user: { id: reportPersonId("user-jo") },
      tags: { surface: "app", browser: "safari", os: "ios", plan: "self" },
      exception: { values: [{ type: "TypeError", value: "Cannot read <text> of undefined" }] },
    });
    expect(JSON.stringify(event)).not.toContain("ip_address");
  });

  it("TEL-3: backs off from 5 minutes to 6 hours while a send fails, keeping the reports", async () => {
    await keepClientReports(db, jo, batch, { limiter: open });
    umami.answer(503);
    const now = nowInstant();
    expect(await sendDueReports(db, { now })).toBe("failed");
    const first = await db.reportSender.findFirstOrThrow();
    expect(first).toMatchObject({ failures: 1, errorCode: "umami_503" });
    expect(toInstant(first.nextAttemptAt ?? new Date(0)).equals(now.add({ minutes: 5 }))).toBe(
      true,
    );
    expect(await sendDueReports(db, { now: now.add({ minutes: 4 }) })).toBe("waiting");
    expect(await sendDueReports(db, { now: now.add({ minutes: 5 }) })).toBe("failed");
    expect((await db.reportSender.findFirstOrThrow()).failures).toBe(2);
    await db.reportSender.updateMany({ data: { failures: 20, nextAttemptAt: null } });
    expect(await sendDueReports(db, { now })).toBe("failed");
    const capped = await db.reportSender.findFirstOrThrow();
    expect(toInstant(capped.nextAttemptAt ?? new Date(0)).equals(now.add({ hours: 6 }))).toBe(true);
    expect(await db.reportOutbox.count()).toBe(3);
    // Back up: everything goes and the backoff ends.
    umami.answer(200);
    expect(await sendDueReports(db, { now: now.add({ hours: 6 }) })).toBe("sent");
    expect(await db.reportSender.findFirstOrThrow()).toMatchObject({
      failures: 0,
      errorCode: null,
    });
    expect(await db.reportOutbox.count()).toBe(0);
  });

  it("TEL-1: turning the setting off empties the outbox and sends nothing", async () => {
    await keepClientReports(db, jo, batch, { limiter: open });
    await answer(false);
    expect(await sendDueReports(db)).toBe("off");
    expect(await db.reportOutbox.count()).toBe(0);
    expect(umami.requests).toHaveLength(0);
    expect(glitchtip.requests).toHaveLength(0);
  });
});
