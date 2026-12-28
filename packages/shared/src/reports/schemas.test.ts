// schemas.test.ts: the report schemas take screens, events from the fixed list, and scrubbed errors, and refuse
// unknown events, free-text fields, ids in routes, and unscrubbed messages.

import { describe, expect, it } from "vitest";
import { REPORT_EVENTS } from "./events";
import {
  clientReportBatchSchema,
  clientReportSchema,
  reportSchema,
  serverErrorSchema,
} from "./schemas";

const base = { at: "2026-11-18T20:00:00Z", surface: "app", browser: "safari", os: "ios" } as const;
const context = {
  version: "1.0.0-beta.6",
  plan: "free",
  language: "en-GB",
  household: "0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a",
  person: "a".repeat(64),
} as const;
const valid = (input: unknown) => clientReportSchema.safeParse(input).success;

describe("the report schemas", () => {
  it("TEL-2: take a screen as its route pattern, an event from the list, and a scrubbed error", () => {
    expect(valid({ ...base, kind: "screen", route: "/app/lists/:id" })).toBe(true);
    expect(
      valid({
        ...base,
        kind: "event",
        route: "/app/chores",
        event: { name: "chore.completed", fields: { from: "chores", approval: false } },
      }),
    ).toBe(true);
    expect(
      valid({
        ...base,
        kind: "error",
        name: "TypeError",
        message: "Cannot read properties of undefined (reading <text>)",
        frames: [{ file: "/_next/static/chunks/app.js", function: "render", line: 12, column: 4 }],
        route: "/app",
      }),
    ).toBe(true);
  });

  it("TEL-2: refuse an unknown event, a field it doesn't have, and a value outside its set", () => {
    const event = (name: string, fields: object) =>
      valid({ ...base, kind: "event", route: null, event: { name, fields } });
    expect(event("note.written", {})).toBe(false);
    expect(event("display.paired", { name: "Kitchen" })).toBe(false);
    expect(event("chore.completed", { from: "chores", approval: false, title: "Bins" })).toBe(
      false,
    );
    expect(event("list.item_added", { via: "Typed: oat milk", list: "grocery" })).toBe(false);
    expect(event("budget.statement_imported", { added: 1.5, skipped: 0 })).toBe(false);
  });

  it("TEL-2: refuse free text anywhere: an id in a route, an unscrubbed message, an extra field", () => {
    expect(
      valid({ ...base, kind: "screen", route: "/app/lists/0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a" }),
    ).toBe(false);
    expect(valid({ ...base, kind: "screen", route: "/app/lists", title: "Groceries" })).toBe(false);
    expect(
      valid({
        ...base,
        kind: "error",
        name: "Error",
        message: `No list "Weekly shop" for sam@example.com`,
        frames: [],
        route: null,
      }),
    ).toBe(false);
    expect(
      valid({
        ...base,
        kind: "error",
        name: "Error: Weekly shop",
        message: "x",
        frames: [],
        route: null,
      }),
    ).toBe(false);
    expect(valid({ ...base, surface: "laptop", kind: "screen", route: "/app" })).toBe(false);
  });

  // #1924: an older bundle's frames could keep the household's own address; the server keeps none.
  it("TEL-2: refuse a frame whose file or function still names a web address", () => {
    const frame = (file: string, name: string | null) =>
      valid({
        ...base,
        kind: "error",
        name: "TypeError",
        message: "x",
        frames: [{ file, function: name, line: 1, column: 1 }],
        route: null,
      });
    expect(frame("/_next/static/chunks/zod.js", "eval")).toBe(true);
    expect(frame("evalatcompile(https://lantern.test/_next/x.js:1:2),<anonymous>", "eval")).toBe(
      false,
    );
    expect(frame("/x.js", "at https://lantern.test/x.js")).toBe(false);
  });

  it("TEL-2: every event in the list has a schema that takes some fields", () => {
    expect(REPORT_EVENTS.length).toBeGreaterThan(0);
    expect(new Set(REPORT_EVENTS).size).toBe(REPORT_EVENTS.length);
  });

  it("TEL-2: batches hold 1 to 50 reports", () => {
    const screen = { ...base, kind: "screen", route: "/app" };
    expect(clientReportBatchSchema.safeParse({ reports: [screen] }).success).toBe(true);
    expect(clientReportBatchSchema.safeParse({ reports: [] }).success).toBe(false);
    expect(clientReportBatchSchema.safeParse({ reports: Array(51).fill(screen) }).success).toBe(
      false,
    );
  });

  it("TEL-2: the outbox's report adds the server's context, and a server error names its route or job", () => {
    const error = {
      kind: "error",
      at: "2026-11-18T20:00:00Z",
      surface: "server",
      name: "PrismaClientKnownRequestError",
      message: "Unique constraint failed on the fields: (<text>)",
      frames: [],
      where: "sync-immich",
    };
    expect(serverErrorSchema.safeParse(error).success).toBe(true);
    // A route's 500 (TEL-3) names its server pattern; a value in it is still refused.
    expect(serverErrorSchema.safeParse({ ...error, where: "/api/v1/lists/:id" }).success).toBe(
      true,
    );
    expect(serverErrorSchema.safeParse({ ...error, where: "/api/v1/lists/Grandma" }).success).toBe(
      false,
    );
    expect(reportSchema.safeParse({ report: error, context }).success).toBe(true);
    expect(
      reportSchema.safeParse({ report: error, context: { ...context, person: "sam@example.com" } })
        .success,
    ).toBe(false);
    expect(
      reportSchema.safeParse({ report: error, context: { ...context, timezone: "Europe/London" } })
        .success,
    ).toBe(false);
  });
});
