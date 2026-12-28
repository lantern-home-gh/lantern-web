// inbox.int.test.ts: the inbox's settings routes: admins only, the body's checks, a password needed before
// any server is contacted, a server that can't be reached, and disconnecting with nothing connected.

// Logging in for real needs an IMAP server: the watcher's tests use the test stack's (#830). Here a connection is
// refused on a closed local port, which takes the real client's path to a 422 without one. connection.int.test.ts
// covers saving, with the check faked.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import net from "node:net";
import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { DELETE, GET, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const PASSWORD = "app-password-4f9c";
const PATH = "/api/v1/settings/inbox";

const db = getDb();
let seed: EventSeed;
/** A local port nothing listens on: a server was briefly there, then closed. */
let closedPort = 0;

beforeAll(async () => {
  seed = await seedCalendar();
  const server = net.createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  closedPort = (server.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * A mailbox body for PUT.
 *
 * @param changes - What differs from the default.
 * @returns The body.
 */
function mailbox(changes: Record<string, unknown> = {}) {
  return {
    host: "127.0.0.1",
    port: closedPort,
    security: "none",
    username: "family@example.com",
    password: PASSWORD,
    ...changes,
  };
}

/**
 * Calls a route as an admin.
 *
 * @param handler - The route.
 * @param method - Its method.
 * @param body - Sent as JSON.
 * @returns The status and the response's text.
 */
async function asAdmin(handler: Parameters<typeof call>[0], method: string, body?: unknown) {
  const response = await call(handler, method, PATH, { principal: seed.admin, body });
  return { status: response.status, text: await response.text() };
}

describe("/api/v1/settings/inbox", () => {
  it("EML-1: is for admins only", async () => {
    for (const [handler, method] of [
      [GET, "GET"],
      [PUT, "PUT"],
      [DELETE, "DELETE"],
    ] as const) {
      expect((await call(handler, method, PATH, { body: mailbox() })).status).toBe(401);
      for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
        const response = await call(handler, method, PATH, { body: mailbox(), principal });
        expect(response.status).toBe(403);
      }
    }
  });

  it("EML-1: refuses an address with a scheme, a port out of range, or a sender that isn't an address", async () => {
    for (const body of [
      mailbox({ host: "imaps://imap.example.com" }),
      mailbox({ port: 0 }),
      mailbox({ security: "ssl" }),
      mailbox({ extraSenders: ["not an address"] }),
    ]) {
      const response = await asAdmin(PUT, "PUT", body);
      expect(response.status).toBe(400);
    }
  });

  it("EML-1: asks for a password before contacting any server, while none is stored", async () => {
    // An undefined password is left out of the JSON body.
    const response = await asAdmin(PUT, "PUT", mailbox({ password: undefined }));
    expect(response.status).toBe(422);
    expect(JSON.parse(response.text)).toMatchObject({ code: "password_required" });
  });

  it("EML-1: answers 422 inbox_unreachable for a server that refuses the connection, and saves nothing", async () => {
    const response = await asAdmin(PUT, "PUT", mailbox());
    expect(response.status).toBe(422);
    expect(JSON.parse(response.text)).toMatchObject({ code: "inbox_unreachable" });
    expect(response.text).not.toContain(PASSWORD);
    expect(await db.inboxMailbox.count()).toBe(0);
    expect(await asAdmin(GET, "GET")).toEqual({ status: 200, text: '{"connection":null}' });
  });

  it("EML-1: disconnects repeatably, even with nothing connected", async () => {
    expect((await asAdmin(DELETE, "DELETE")).status).toBe(204);
    expect((await asAdmin(DELETE, "DELETE")).status).toBe(204);
  });
});
