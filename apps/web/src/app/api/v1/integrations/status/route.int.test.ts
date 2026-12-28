// route.int.test.ts: GET /api/v1/integrations/status.

// Admins only (401 without credentials, 403 for anyone else), listing subscribed calendars with their sync state and
// error, outbound feeds with their last fetch, holiday calendars, and the mailbox and the AI provider once they're set
// up, never with a password or a key.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { integrationsStatusSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
  const db = getDb();
  const proton = await db.calendar.create({
    data: { kind: "feed", name: "Nguyens", color: "lime" },
  });
  await db.calendarFeed.create({
    data: {
      calendarId: proton.id,
      urlEncrypted: "v1.secret",
      host: "calendar.proton.me",
      errorCode: "not_found",
      failures: 2,
    },
  });
  await db.outboundFeed.create({ data: { name: "For Grandma", tokenHash: "f".repeat(64) } });
  await db.calendar.create({
    data: {
      kind: "holiday",
      name: "Scotland",
      color: "slate",
      holidayCountry: "GB",
      holidayRegion: "SCT",
    },
  });
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/integrations/status", () => {
  it("is for admins only", async () => {
    expect((await call(GET, "GET", "/api/v1/integrations/status")).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
      expect((await call(GET, "GET", "/api/v1/integrations/status", { principal })).status).toBe(
        403,
      );
    }
  });

  it("lists every service with its state, and never a link", async () => {
    const response = await call(GET, "GET", "/api/v1/integrations/status", {
      principal: seed.admin,
    });
    const text = await response.text();
    expect(text).not.toContain("v1.secret");
    const status = integrationsStatusSchema.parse(JSON.parse(text));
    expect(status.calendars).toMatchObject([
      { name: "Nguyens", provider: "proton", host: "calendar.proton.me", errorCode: "not_found" },
    ]);
    expect(status.feeds).toMatchObject([{ name: "For Grandma", lastFetchedAt: null }]);
    expect(status.holidays).toEqual([
      expect.objectContaining({ name: "Scotland", country: "GB", region: "SCT" }),
    ]);
    // Immich isn't connected; immich.int.test.ts covers it connected.
    expect(status.immich).toBeNull();
    expect(status.inbox).toBeNull();
    expect(status.ai).toBeNull();
  });

  it("OPS-3: lists the mailbox with the watcher's last check, and the AI provider, without their secrets", async () => {
    const db = getDb();
    await db.inboxMailbox.create({
      data: {
        host: "imap.fastmail.com",
        port: 993,
        security: "tls",
        username: "family@example.com",
        passwordEncrypted: "v1.mailbox-secret",
        folder: "Lantern",
        uidValidity: 7n,
        lastUid: 12n,
        lastCheckedAt: new Date("2031-03-03T10:00:00Z"),
        failures: 1,
        errorCode: "inbox_unauthorized",
      },
    });
    await db.aiProvider.create({
      data: {
        kind: "openai",
        endpoint: "http://ollama.home.lan:11434/v1",
        model: "llama3.2",
        apiKeyEncrypted: "v1.ai-secret",
      },
    });
    try {
      const response = await call(GET, "GET", "/api/v1/integrations/status", {
        principal: seed.admin,
      });
      const text = await response.text();
      expect(text).not.toContain("mailbox-secret");
      expect(text).not.toContain("ai-secret");
      const status = integrationsStatusSchema.parse(JSON.parse(text));
      expect(status.inbox).toMatchObject({
        host: "imap.fastmail.com",
        username: "family@example.com",
        folder: "Lantern",
        errorCode: "inbox_unauthorized",
      });
      expect(status.inbox?.lastCheckedAt?.toString()).toBe("2031-03-03T10:00:00Z");
      expect(status.ai).toEqual({
        kind: "openai",
        model: "llama3.2",
        host: "ollama.home.lan:11434",
      });

      await db.aiProvider.updateMany({ data: { kind: "anthropic", endpoint: null } });
      const anthropic = await call(GET, "GET", "/api/v1/integrations/status", {
        principal: seed.admin,
      });
      expect(integrationsStatusSchema.parse(await anthropic.json()).ai).toEqual({
        kind: "anthropic",
        model: "llama3.2",
        host: null,
      });
    } finally {
      await db.inboxMailbox.deleteMany({});
      await db.aiProvider.deleteMany({});
    }
  });

  it("AI-7: shows the duplicate check's last run and error while AI is on, and nothing while it's off", async () => {
    const db = getDb();
    const read = async () =>
      integrationsStatusSchema.parse(
        await (
          await call(GET, "GET", "/api/v1/integrations/status", { principal: seed.admin })
        ).json(),
      ).duplicates;
    try {
      await db.duplicateCheck.create({
        data: { checkedAt: new Date("2031-03-12T07:30:00Z"), errorCode: "ai_rate_limited" },
      });
      // AI off: nothing about it shows, whatever the worker kept.
      expect(await read()).toBeNull();
      await db.aiProvider.create({
        data: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
      });
      const shown = await read();
      expect(shown?.checkedAt?.epochMilliseconds).toBe(Date.parse("2031-03-12T07:30:00Z"));
      expect(shown?.errorCode).toBe("ai_rate_limited");
      // A code that isn't the provider's own reads as unreachable.
      await db.duplicateCheck.update({
        where: { singleton: true },
        data: { errorCode: "unavailable" },
      });
      expect((await read())?.errorCode).toBe("ai_unreachable");
    } finally {
      await db.duplicateCheck.deleteMany({});
      await db.aiProvider.deleteMany({});
    }
  });

  it("LNK-2: lists each linked household with its last contact, and an error while a push to it fails", async () => {
    const db = getDb();
    const read = async () =>
      integrationsStatusSchema.parse(
        await (
          await call(GET, "GET", "/api/v1/integrations/status", { principal: seed.admin })
        ).json(),
      ).links;
    const link = await db.link.create({
      data: {
        peerLinkId: "0190f3a0-0000-7000-8000-0000000000aa",
        peerName: "Garcia",
        peerAddress: "https://lantern.garcia.example",
        peerPublicKey: "A".repeat(43),
        lastContactAt: new Date("2031-03-12T07:30:00Z"),
      },
    });
    try {
      const [healthy] = (await read()) ?? [];
      expect(healthy).toMatchObject({ id: link.id, peerName: "Garcia", errorCode: null });
      expect(healthy?.lastContactAt?.epochMilliseconds).toBe(Date.parse("2031-03-12T07:30:00Z"));
      const album = await db.album.create({ data: { name: "Summer" } });
      await db.linkAlbumShare.create({
        data: { linkId: link.id, albumId: album.id, failures: 1, errorCode: "link_unreachable" },
      });
      expect((await read())?.[0]?.errorCode).toBe("link_unreachable");
    } finally {
      await db.link.deleteMany({});
      await db.album.deleteMany({});
    }
  });
});
