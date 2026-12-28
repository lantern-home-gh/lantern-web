// messages.int.test.ts: GET /api/v1/inbox/messages: the processing log, for admins only, newest first.

process.env.APP_BASE_URL = "http://localhost:3000";

import { getDb } from "@app/core";
import { inboxMessagesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const PATH = "/api/v1/inbox/messages";
const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
  for (const [index, subject] of ["First", "Second"].entries()) {
    await db.inboxMessage.create({
      data: {
        messageId: `<m${String(index)}@example.com>`,
        fromAddress: "school@example.org",
        subject,
        receivedAt: new Date("2026-10-23T09:00:00Z"),
        status: "logged",
        actions: [{ kind: "calendar", method: "REQUEST" }, { kind: "from a later version" }],
      },
    });
  }
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("GET /api/v1/inbox/messages", () => {
  it("EML-4: is for admins only", async () => {
    expect((await call(GET, "GET", PATH)).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
      expect((await call(GET, "GET", PATH, { principal })).status).toBe(403);
    }
  });

  it("EML-4: answers the log newest first, leaving out actions it doesn't know", async () => {
    const response = await call(GET, "GET", PATH, { principal: seed.admin });
    expect(response.status).toBe(200);
    const page = inboxMessagesResponseSchema.parse(await response.json());
    expect(page.messages.map((message) => message.subject)).toEqual(["Second", "First"]);
    expect(page.messages[0]?.actions).toEqual([{ kind: "calendar", method: "REQUEST" }]);
    expect(page.next).toBeNull();
  });

  it("EML-4: refuses a cursor that isn't an id", async () => {
    const response = await call(GET, "GET", `${PATH}?after=nope`, { principal: seed.admin });
    expect(response.status).toBe(400);
  });
});
