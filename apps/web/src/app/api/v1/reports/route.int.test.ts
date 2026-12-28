// route.int.test.ts: POST /api/v1/reports through the wrapper, a route's 500 kept as an error report, and the leak
// check: a household's known names, emails, and words, typed where the app takes them, reach no batch sent.

// TEL-3 (#1873, SPEC Section 6.21): "a test that types known words, names, and email addresses into the app finds none
// of them in any batch sent."

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, sendDueReports } from "@app/core";
import { reportsResponseSchema, routePattern, scrubMessage, type ClientReport } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defineRoute } from "@/server/route";
import {
  serveReportsFake,
  type ReportsFake,
} from "../../../../../../../packages/core/src/reports/test-support";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PUT as SETTINGS } from "../settings/reports/route";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let umami: ReportsFake;
let glitchtip: ReportsFake;

/** What the household holds that no report may carry. */
const KNOWN = [
  "Wexleys",
  "Persephone",
  "Quill",
  "persephone.quill@example.org",
  "Marmalade",
  "Brindle",
  "London",
  "jo@example.com",
];

/**
 * A client's report, from Safari on an iPhone.
 *
 * @param report - The report's own fields.
 * @returns The report.
 */
const from = (report: Record<string, unknown>) =>
  ({
    at: "2026-11-18T20:00:00Z",
    surface: "app",
    browser: "safari",
    os: "ios",
    ...report,
  }) as unknown as ClientReport;

/**
 * Sends a batch.
 *
 * @param reports - The batch.
 * @param principal - Who sends it; the adult by default.
 * @returns The response.
 */
const send = (reports: unknown[], principal = seed.adult) =>
  call(POST, "POST", "/api/v1/reports", { principal, body: { reports } });

beforeAll(async () => {
  seed = await seedCalendar();
  umami = await serveReportsFake();
  glitchtip = await serveReportsFake();
  process.env.APP_TELEMETRY_SITE = "site-1";
  process.env.APP_TELEMETRY_DSN = `http://publickey@${glitchtip.origin.slice("http://".length)}/3`;
  await db.household.updateMany({ data: { name: "The Wexleys" } });
  await db.member.create({
    data: { name: "Persephone Quill", color: "coral", role: "adult", sortOrder: 9 },
  });
});

beforeEach(async () => {
  process.env.APP_TELEMETRY_URL = umami.origin;
  await db.household.updateMany({ data: { reportsOn: true, reportsAnsweredAt: new Date() } });
  await db.reportOutbox.deleteMany({});
});

afterAll(async () => {
  await seed.listener.stop();
  await umami.close();
  await glitchtip.close();
  await db.$disconnect();
});

describe("POST /api/v1/reports", () => {
  it("TEL-3: needs a signed-in person or a paired display", async () => {
    const screen = from({ kind: "screen", route: "/app" });
    expect(
      (await call(POST, "POST", "/api/v1/reports", { body: { reports: [screen] } })).status,
    ).toBe(401);
    expect(reportsResponseSchema.parse(await (await send([screen], seed.display)).json())).toEqual({
      kept: 1,
    });
    expect(
      reportsResponseSchema.parse(await (await send([screen], seed.contributor)).json()),
    ).toEqual({
      kept: 1,
    });
  });

  it("TEL-2: refuses whatever its schemas don't take: free text, an extra field, an unscrubbed message", async () => {
    const refused = [
      from({ kind: "screen", route: "/app/lists/0192f0e1-7c1a-7000-8000-000000000000" }),
      from({
        kind: "event",
        route: null,
        event: { name: "habit.logged", fields: { period: "day", note: "Persephone" } },
      }),
      from({ kind: "error", route: null, name: "Error", message: "Lost 'Marmalade'", frames: [] }),
      from({ kind: "screen", route: "/app", surface: "Persephone's phone" }),
    ];
    for (const report of refused) expect((await send([report])).status).toBe(400);
    expect(await db.reportOutbox.count()).toBe(0);
  });

  it("TEL-3: keeps nothing while APP_TELEMETRY_URL is empty, and nothing from an unanswered household", async () => {
    const screen = from({ kind: "screen", route: "/app" });
    process.env.APP_TELEMETRY_URL = "";
    expect(reportsResponseSchema.parse(await (await send([screen])).json())).toEqual({ kept: 0 });
    process.env.APP_TELEMETRY_URL = umami.origin;
    await db.household.updateMany({ data: { reportsAnsweredAt: null } });
    expect(reportsResponseSchema.parse(await (await send([screen])).json())).toEqual({ kept: 0 });
    expect(await db.reportOutbox.count()).toBe(0);
  });

  it("TEL-1: an admin turning reports off empties the outbox", async () => {
    await send([from({ kind: "screen", route: "/app" })]);
    expect(await db.reportOutbox.count()).toBe(1);
    expect(
      (
        await call(SETTINGS, "PUT", "/api/v1/settings/reports", {
          principal: seed.admin,
          body: { on: false },
        })
      ).status,
    ).toBe(200);
    expect(await db.reportOutbox.count()).toBe(0);
  });

  it("TEL-3: keeps a route's 500 as an error report, named by its pattern", async () => {
    const BROKEN = defineRoute<undefined, undefined, { listId: string }>({
      method: "GET",
      auth: "public",
      handler: () => {
        throw new Error("Lost 'Marmalade Errands' for persephone.quill@example.org");
      },
    });
    const response = await call(
      BROKEN,
      "GET",
      "/api/v1/lists/0192f0e1-7c1a-7000-8000-000000000000",
      {
        params: { listId: "0192f0e1-7c1a-7000-8000-000000000000" },
      },
    );
    expect(response.status).toBe(500);
    await expect.poll(() => db.reportOutbox.count()).toBe(1);
    expect((await db.reportOutbox.findFirstOrThrow()).body).toMatchObject({
      report: { where: "/api/v1/lists/:id", message: "Lost <text> for <email>" },
    });
  });

  it("TEL-3: carries none of the household's names, emails, or words in any batch sent", async () => {
    // What the app sends after someone types these words: screens by their patterns, events by their fields, and
    // errors scrubbed on the way.
    await send([
      from({
        kind: "screen",
        route: routePattern("/app/lists/0192f0e1-7c1a-7000-8000-000000000000?q=Marmalade"),
      }),
      from({
        kind: "event",
        route: "/app/lists",
        event: { name: "list.item_added", fields: { via: "voice", list: "grocery" } },
      }),
      from({
        kind: "error",
        route: "/app/more/settings/household",
        name: "TypeError",
        message: scrubMessage(
          `Cannot save "The Wexleys" for persephone.quill@example.org at '42 Brindle Lane' in 'Europe/London'`,
        ),
        frames: [{ file: "/_next/static/chunks/app.js", function: "save", line: 3, column: 9 }],
      }),
    ]);
    // And one of the server's own, thrown with them in its message.
    const BROKEN = defineRoute({
      method: "GET",
      auth: "public",
      handler: () => {
        throw new Error(`Failed for "Persephone Quill" <jo@example.com> in 'The Wexleys'`);
      },
    });
    await call(BROKEN, "GET", "/api/v1/household");
    await expect.poll(() => db.reportOutbox.count()).toBe(4);

    expect(await sendDueReports(db)).toBe("sent");
    const sent = [...umami.requests, ...glitchtip.requests];
    expect(umami.requests.length).toBeGreaterThan(0);
    expect(glitchtip.requests.length).toBe(2);
    const household = await db.household.findFirstOrThrow({ select: { id: true } });
    for (const request of sent) {
      const whole =
        `${request.path}\n${JSON.stringify(request.headers)}\n${request.body}`.toLowerCase();
      for (const word of [...KNOWN, household.id, "user-jo", "user-sam"]) {
        expect(whole).not.toContain(word.toLowerCase());
      }
    }
  });
});
