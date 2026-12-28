// media-tickets.int.test.ts: the mobile app's media tickets against the test database.

// A ticket from an app token stands for its login until it expires or the token is revoked; a ticket altered in any
// part, malformed, or signed with another secret stands for nothing; and a browser without an app token gets none.

import { Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAccount } from "../auth/account";
import { createAuth } from "../auth/auth";
import { sha256Hex } from "../crypto";
import { getDb } from "../db";
import { ForbiddenError, UnauthenticatedError } from "../errors";
import { createMediaTicket, MEDIA_TICKET_HOURS, principalFromMediaTicket } from "./media-tickets";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const TOKEN = "lantern_app_media";
const now = Temporal.Instant.from("2031-03-03T10:00:00.250Z");
const asApp = new Headers({ authorization: `Bearer ${TOKEN}` });
let userId: string;
let tokenId: string;

beforeAll(async () => {
  const auth = createAuth(db, { APP_BASE_URL: "http://localhost:3000", APP_SECRET_KEY: SECRET });
  const user = await createAccount(
    { email: "pat@example.com", name: "Pat", password: "correct horse battery staple" },
    auth,
  );
  userId = user.id;
  const row = await db.appToken.create({
    data: { userId, name: "Phone", tokenHash: sha256Hex(TOKEN) },
  });
  tokenId = row.id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("media tickets", () => {
  it("APP-6: stand for the app's login for a day, to the second", async () => {
    const { ticket, expiresAt } = await createMediaTicket(db, asApp, { secret: SECRET, now });
    expect(expiresAt.toString()).toBe("2031-03-04T10:00:00Z");
    expect(ticket.startsWith(`${tokenId}.`)).toBe(true);
    const before = now.add({ hours: MEDIA_TICKET_HOURS - 1 });
    expect(
      await principalFromMediaTicket(db, ticket, { secret: SECRET, now: before }),
    ).toMatchObject({
      kind: "user",
      userId,
    });
    expect(
      await principalFromMediaTicket(db, ticket, { secret: SECRET, now: expiresAt }),
    ).toBeNull();
  });

  it("stand for nothing altered, malformed, or under another secret", async () => {
    const { ticket } = await createMediaTicket(db, asApp, { secret: SECRET, now });
    const [id, expiry, signature] = ticket.split(".");
    const later = String(Number(expiry) + 86_400);
    for (const bad of [
      `${id ?? ""}.${later}.${signature ?? ""}`,
      `0190f3a0-0000-7000-8000-000000000000.${expiry ?? ""}.${signature ?? ""}`,
      `${ticket}.extra`,
      "nonsense",
      "",
    ]) {
      expect(await principalFromMediaTicket(db, bad, { secret: SECRET, now })).toBeNull();
    }
    expect(
      await principalFromMediaTicket(db, ticket, { secret: "another secret entirely", now }),
    ).toBeNull();
  });

  it("are only an app's, and end with its token", async () => {
    await expect(
      createMediaTicket(db, new Headers(), { secret: SECRET, now }),
    ).rejects.toMatchObject({
      constructor: ForbiddenError,
      code: "app_token_required",
    });
    const { ticket } = await createMediaTicket(db, asApp, { secret: SECRET, now });
    await db.appToken.update({ where: { id: tokenId }, data: { revokedAt: new Date() } });
    expect(await principalFromMediaTicket(db, ticket, { secret: SECRET, now })).toBeNull();
    await expect(createMediaTicket(db, asApp, { secret: SECRET, now })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });
});
