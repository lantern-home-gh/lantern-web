// server.test.ts: the demo's server, booted on PGlite with the real route handlers, answering as the app would ask.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEMO_TIME_ZONE } from "@app/core";
import { Temporal } from "@app/shared";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { routeDir, type DemoRoute, type RouteModule } from "./routes";
import { demoTimeZone, startDemoServer, type DemoServer } from "./server";

const API = join(import.meta.dirname, "../app/api/v1");
const MIGRATIONS = join(import.meta.dirname, "../../../../packages/core/prisma/migrations");
const ORIGIN = "http://demo.test";
/** The visitor's zone: a day ahead of the seed's own New York for most of the day, so a mix-up shows. */
const VISITOR_ZONE = "Asia/Tokyo";

let pglite: PGlite;
let server: DemoServer;

beforeAll(async () => {
  const files = readdirSync(API, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith("route.ts"),
  );
  const routes: DemoRoute[] = await Promise.all(
    files.map(async (file) => ({
      dir: routeDir(`app/api/v1/${file.replaceAll("\\", "/")}`),
      module: (await import(join(API, file))) as RouteModule,
    })),
  );
  const migrations = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(MIGRATIONS, name, "migration.sql"), "utf8") }));
  pglite = await PGlite.create();
  server = await startDemoServer({
    pglite,
    migrations,
    routes,
    origin: ORIGIN,
    timeZone: VISITOR_ZONE,
  });
}, 120_000);

afterAll(async () => {
  await pglite.close();
});

/**
 * Sends a request as the app's host would: under the page's address for the server, with the demo's token.
 *
 * @param method - The method.
 * @param path - The path after `/api/v1/`.
 * @param body - A JSON body, for a write.
 * @returns The status and the parsed body.
 */
async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { authorization: `Bearer ${server.token}` };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    headers["idempotency-key"] = crypto.randomUUID();
  }
  const response = await server.handle(
    new Request(`${ORIGIN}/demo/server/api/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown) };
}

describe("the demo's server", () => {
  it("SITE-6: signs the app in as the demo's admin", async () => {
    const me = await call("GET", "me");
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ member: { role: "admin" } });
  });

  // The write that deadlocked before the adapter nested transactions, while an idempotent write held two at once
  // (until #1340); a chore completion still runs its own inside the request.
  it("completes a chore and credits it", async () => {
    // The demo household's today, which the seed's chores are placed on.
    const today = Temporal.Now.plainDateISO(VISITOR_ZONE).toString();
    const day = (await call("GET", `chores/occurrences?date=${today}`)).body as {
      columns: {
        memberId: string;
        occurrences: { choreId: string; key: string; completion: unknown }[];
      }[];
    };
    const open = day.columns
      .flatMap((column) =>
        column.occurrences.map((occurrence) => ({ ...occurrence, memberId: column.memberId })),
      )
      .find((occurrence) => occurrence.completion === null);
    expect(open).toBeDefined();
    if (open === undefined) return;
    const done = await call("POST", `chores/${open.choreId}/occurrences/${open.key}/complete`, {
      memberId: open.memberId,
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ completion: { status: expect.any(String) as string } });
  });

  // The app formats in the household's zone, so a household in New York put the family's 8 AM at 9 or 10 PM in Tokyo
  // (as New York is on daylight saving time or not), and Chores and To-dos (which count days in it) on another day
  // than the visitor's (#1388).
  it("SITE-6: seeds the household in the visitor's zone", async () => {
    const household = await call("GET", "household");
    expect(household).toMatchObject({ status: 200, body: { timezone: VISITOR_ZONE } });
  });

  it("SITE-6: puts the seeded dentist at 10:00 AM today on the visitor's clock", async () => {
    const today = Temporal.Now.plainDateISO(VISITOR_ZONE);
    const day = (date: Temporal.PlainDate) =>
      date.toZonedDateTime(VISITOR_ZONE).toInstant().toString();
    const occurrences = (
      await call("GET", `events?start=${day(today)}&end=${day(today.add({ days: 1 }))}`)
    ).body as { title: string; when: { allDay: boolean; start?: string; tzid?: string } }[];
    const dentist = occurrences.find((occurrence) => occurrence.title === "Dentist: Maya");
    expect(dentist?.when).toMatchObject({ allDay: false, tzid: VISITOR_ZONE });
    const start = Temporal.Instant.from(dentist?.when.start ?? "").toZonedDateTimeISO(VISITOR_ZONE);
    expect(start.toPlainDate().equals(today)).toBe(true);
    expect(start.toPlainTime().toString()).toBe("10:00:00");
  });

  it("adds a list item", async () => {
    const lists = (await call("GET", "lists")).body as { id: string; isDefaultGrocery: boolean }[];
    const grocery = lists.find((list) => list.isDefaultGrocery);
    expect(grocery).toBeDefined();
    const added = await call("POST", `lists/${grocery?.id ?? ""}/items`, { text: "Oat milk" });
    expect(added.status).toBe(201);
  });

  // Screens refresh from the change stream: in the demo it relays PGlite's own notices, as the server's LISTEN would.
  it("streams a write's change notice", async () => {
    const response = await server.handle(
      new Request(`${ORIGIN}/demo/server/api/v1/stream`, {
        headers: { authorization: `Bearer ${server.token}` },
      }),
    );
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (needle: string) => {
      while (!text.includes(needle)) {
        const next = await reader?.read();
        if (next === undefined || next.done) break;
        text += decoder.decode(next.value);
      }
    };
    await until("event: hello");
    const lists = (await call("GET", "lists")).body as { id: string; isDefaultGrocery: boolean }[];
    const grocery = lists.find((list) => list.isDefaultGrocery);
    await call("POST", `lists/${grocery?.id ?? ""}/items`, { text: "Rye bread" });
    await until("list_item");
    await reader?.cancel();
    expect(text).toContain("event: changed");
  });

  it("answers a route it leaves out with demo_unavailable", async () => {
    const answer = await call("PUT", "me/password", { current: "x", password: "y" });
    expect(answer).toMatchObject({ status: 403, body: { code: "demo_unavailable" } });
  });

  it("answers an unknown path and a missing method as the server would", async () => {
    expect((await call("GET", "nothing-here")).status).toBe(404);
    expect((await call("DELETE", "me")).status).toBe(405);
  });

  it("SITE-6: pairs the demo's wall display, whose token is a bearer as the app's is", async () => {
    const response = await server.handle(
      new Request(`${ORIGIN}/demo/server/api/v1/devices/current`, {
        headers: { authorization: `Bearer ${server.displayToken}` },
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ name: "Kitchen display" });
  });

  it("refuses a request without the token", async () => {
    const response = await server.handle(new Request(`${ORIGIN}/api/v1/me`));
    expect(response.status).toBe(401);
  });
});

describe("demoTimeZone", () => {
  it("SITE-6: keeps the visitor's zone", () => {
    expect(demoTimeZone("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(demoTimeZone("UTC")).toBe("UTC");
  });

  // The household's schema refuses these, and every read of /household checks it, so the app wouldn't start.
  it("keeps the seed's own zone for none, an unknown zone, or an offset", () => {
    expect(demoTimeZone(undefined)).toBe(DEMO_TIME_ZONE);
    expect(demoTimeZone("Mars/Olympus_Mons")).toBe(DEMO_TIME_ZONE);
    expect(demoTimeZone("+09:00")).toBe(DEMO_TIME_ZONE);
  });
});
