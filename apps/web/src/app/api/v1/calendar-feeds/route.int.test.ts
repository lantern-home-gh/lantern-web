// route.int.test.ts: outbound feeds: /api/v1/calendar-feeds for admins and adults only (401 without credentials; 403
// for a child, a contributor, and a display, even with a PIN); the link shown once, when made or rotated.

// The public /feeds/<token>.ics serving the calendar with an ETag and 304, refusing an unknown, rotated-away, or
// revoked token with the same 404, and a link fetched too often with 429.

process.env.APP_BASE_URL = "https://lantern.example.com";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  nowInstant,
  outboundFeedSchema,
  outboundFeedWithLinkSchema,
  outboundFeedsResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as FEED } from "../../../feeds/[file]/route";
import { POST as CREATE_EVENT } from "../events/route";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { POST as ROTATE } from "./[id]/rotate-token/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
  await call(CREATE_EVENT, "POST", "/api/v1/events", {
    principal: seed.admin,
    body: {
      title: "Parents' evening",
      description: "Room 4",
      when: {
        allDay: false,
        start: nowInstant().add({ hours: 48 }).round("minute").toString(),
        end: nowInstant().add({ hours: 49 }).round("minute").toString(),
        tzid: "Europe/London",
      },
    },
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

// Fetches a feed link the way a calendar app does: no credentials, maybe an ETag.
async function fetchFeed(url: string, etag?: string): Promise<Response> {
  const file = new URL(url).pathname.split("/").at(-1) ?? "";
  return FEED(new Request(url, { headers: etag === undefined ? {} : { "If-None-Match": etag } }), {
    params: Promise.resolve({ file }),
  });
}

describe("/api/v1/calendar-feeds", () => {
  it("is for admins and adults: 401 without credentials, 403 for a child, a contributor, and a display", async () => {
    expect((await call(GET, "GET", "/api/v1/calendar-feeds")).status).toBe(401);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/calendar-feeds", { principal })).status).toBe(403);
      expect(
        (await call(POST, "POST", "/api/v1/calendar-feeds", { principal, body: { name: "x" } }))
          .status,
      ).toBe(403);
    }
  });

  // #1766: a feed's link carries the calendars it names to whoever holds it, so no display makes, lists, changes,
  // rotates, or revokes one, even with an admin's PIN, while the adult's session can.
  it("refuses a display every feeds route, even with an admin's PIN", async () => {
    const made = outboundFeedWithLinkSchema.parse(
      await (
        await call(POST, "POST", "/api/v1/calendar-feeds", {
          principal: seed.adult,
          body: { name: "For the sitter" },
        })
      ).json(),
    );
    const params = { id: made.id };
    const principal = seed.elevatedAdmin;
    const answers = [
      await call(GET, "GET", "/api/v1/calendar-feeds", { principal }),
      await call(POST, "POST", "/api/v1/calendar-feeds", { principal, body: { name: "x" } }),
      await call(PATCH, "PATCH", `/api/v1/calendar-feeds/${made.id}`, {
        principal,
        params,
        body: { name: "y" },
      }),
      await call(ROTATE, "POST", `/api/v1/calendar-feeds/${made.id}/rotate-token`, {
        principal,
        params,
      }),
      await call(DELETE, "DELETE", `/api/v1/calendar-feeds/${made.id}`, { principal, params }),
    ];
    expect(answers.map((answer) => answer.status)).toEqual([403, 403, 403, 403, 403]);
    // Still the adult's, unchanged, and theirs to revoke, which leaves the next test an empty list.
    const listed = await call(GET, "GET", "/api/v1/calendar-feeds", { principal: seed.adult });
    expect(listed.status).toBe(200);
    expect(JSON.stringify(await listed.json())).toContain("For the sitter");
    const revoked = await call(DELETE, "DELETE", `/api/v1/calendar-feeds/${made.id}`, {
      principal: seed.adult,
      params,
    });
    expect(revoked.status).toBe(204);
  });

  it("makes a feed, shows its link once, serves it, rotates it, and revokes it", async () => {
    const created = outboundFeedWithLinkSchema.parse(
      await (
        await call(POST, "POST", "/api/v1/calendar-feeds", {
          principal: seed.adult,
          body: { name: "Family" },
        })
      ).json(),
    );
    expect(created.url).toMatch(/^https:\/\/lantern\.example\.com\/feeds\/[A-Za-z0-9_-]{43}\.ics$/);
    expect(created).toMatchObject({ memberIds: null, includeImported: false, includeNotes: false });
    const listed = outboundFeedsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/calendar-feeds", { principal: seed.admin })).json(),
    );
    expect(listed.map((feed) => feed.id)).toEqual([created.id]);
    expect(JSON.stringify(listed)).not.toContain("/feeds/");

    const served = await fetchFeed(created.url);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(served.headers.get("set-cookie")).toBeNull();
    const text = await served.text();
    expect(text).toContain("SUMMARY:Parents' evening\r\n");
    expect(text).not.toContain("Room 4");
    const etag = served.headers.get("etag") ?? "";
    expect((await fetchFeed(created.url, etag)).status).toBe(304);

    const withNotes = await call(PATCH, "PATCH", `/api/v1/calendar-feeds/${created.id}`, {
      principal: seed.adult,
      params: { id: created.id },
      body: { includeNotes: true },
    });
    expect(outboundFeedSchema.parse(await withNotes.json()).includeNotes).toBe(true);
    const changed = await fetchFeed(created.url, etag);
    expect(changed.status).toBe(200);
    expect(await changed.text()).toContain("DESCRIPTION:Room 4\r\n");

    const rotated = outboundFeedWithLinkSchema.parse(
      await (
        await call(ROTATE, "POST", `/api/v1/calendar-feeds/${created.id}/rotate-token`, {
          principal: seed.admin,
          params: { id: created.id },
        })
      ).json(),
    );
    expect(rotated.url).not.toBe(created.url);
    expect((await fetchFeed(created.url)).status).toBe(404);
    expect((await fetchFeed(rotated.url)).status).toBe(200);
    const fetched = outboundFeedsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/calendar-feeds", { principal: seed.admin })).json(),
    );
    expect(fetched[0]?.lastFetchedAt).not.toBeNull();

    const revoked = await call(DELETE, "DELETE", `/api/v1/calendar-feeds/${created.id}`, {
      principal: seed.adult,
      params: { id: created.id },
    });
    expect(revoked.status).toBe(204);
    expect((await fetchFeed(rotated.url)).status).toBe(404);
    expect(
      outboundFeedsResponseSchema.parse(
        await (await call(GET, "GET", "/api/v1/calendar-feeds", { principal: seed.admin })).json(),
      ),
    ).toEqual([]);
  });

  // Reaching the limit takes 121 fetches, each rendering the whole calendar: about Vitest's default 5 seconds, which a
  // busy runner passes, so this test gets 30.
  it("answers an unknown or malformed link with 404, and one fetched too often with 429", async () => {
    expect(
      (await fetchFeed(`https://lantern.example.com/feeds/${"a".repeat(43)}.ics`)).status,
    ).toBe(404);
    expect((await fetchFeed("https://lantern.example.com/feeds/nope.ics")).status).toBe(404);
    const created = outboundFeedWithLinkSchema.parse(
      await (
        await call(POST, "POST", "/api/v1/calendar-feeds", {
          principal: seed.admin,
          body: { name: "Busy", memberIds: [seed.ids.adult] },
        })
      ).json(),
    );
    let status = 200;
    for (let fetch = 0; fetch < 121 && status === 200; fetch += 1) {
      status = (await fetchFeed(created.url)).status;
    }
    expect(status).toBe(429);
  }, 30_000);
});
