// reset.int.test.ts: reset to demo against a real database.

// Outside production it empties every app table, logins and sessions included, and the stored files, and seeds again
// with a new random admin password that signs in while the old one no longer does; it is audited; in production it
// refuses before touching anything.

import { readdir } from "node:fs/promises";
import { Temporal, mediaKey } from "@app/shared";
import pino from "pino";
import { afterAll, describe, expect, it } from "vitest";
import { importFileName, readImportFile, writeImportFile } from "../ai/files";
import { createAuth } from "../auth/auth";
import { getDb } from "../db";
import { NotFoundError } from "../errors";
import { demoPlan } from "./plan";
import { photoDirectory, writePhotoFiles } from "../files/photos";
import { readUploadFile, writeUploadFile } from "../uploads/files";
import { resetToDemo } from "./reset";
import { seedDemo, type SeedResult } from "./seed";

const db = getDb();
const auth = createAuth(db, {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
});
const TODAY = Temporal.PlainDate.from("2031-03-12");
const logger = pino({ level: "silent" });
const requestedBy = { userId: "user-who-asked", memberId: null };
let first: SeedResult;

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Whether a password signs the demo admin in.
 *
 * @param email - The demo admin's email.
 * @param password - The password to try.
 * @returns True when Better Auth accepts it.
 */
async function signsIn(email: string, password: string): Promise<boolean> {
  try {
    await auth.api.signInEmail({ body: { email, password } });
    return true;
  } catch {
    return false;
  }
}

// A reset seeds again, drawing every demo photo: slower than a unit of work on CI (#637).
describe("resetToDemo", { timeout: 30_000 }, () => {
  it("refuses in production and changes nothing", async () => {
    first = await seedDemo(db, { auth, today: TODAY, logger });
    await expect(
      resetToDemo(db, {
        env: { ...process.env, APP_ENV: "prod" },
        auth,
        today: TODAY,
        logger,
        requestedBy,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      resetToDemo(db, { env: {}, auth, today: TODAY, logger, requestedBy }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await signsIn(first.email, first.password)).toBe(true);
  });

  it("empties everything, logins included, and seeds again with a new password", async () => {
    const old = await db.member.findFirstOrThrow({ where: { role: "admin" } });
    const before = first;
    // Data a person added since the seed, and a session: both must go, and a photo's files with them, an upload
    // waiting for an adult, and an AI import's file (#1379: those two outlived their rows for good).
    await db.member.create({ data: { name: "Extra", color: "teal", role: "child" } });
    const stray = "0190f3a0-0000-7000-8000-0000000000ff";
    await writePhotoFiles(stray, [
      { key: mediaKey(stray, "thumb", "webp"), bytes: new Uint8Array(1) },
    ]);
    const upload = `${stray}.jpg`;
    const importFile = importFileName(stray, { inputType: "pdf" });
    await writeUploadFile(upload, new Uint8Array(1));
    await writeImportFile(importFile, new Uint8Array(1));
    expect(await signsIn(before.email, before.password)).toBe(true);
    expect(await db.session.count()).toBeGreaterThan(0);

    const result = await resetToDemo(db, {
      env: { ...process.env, APP_ENV: "dev" },
      auth,
      today: TODAY,
      logger,
      requestedBy,
    });

    expect(result.password).not.toBe(before.password);
    expect(await signsIn(result.email, before.password)).toBe(false);
    expect(await signsIn(result.email, result.password)).toBe(true);
    expect(await db.member.count()).toBe(demoPlan(TODAY).members.length);
    expect(await db.member.findFirst({ where: { name: "Extra" } })).toBeNull();
    // The demo admin and Grandma Rose, the contributor, each with a login.
    expect(await db.user.count()).toBe(2);
    // The member ids are the plan's, so the admin is the same row id; the login behind it is new.
    const admin = await db.member.findFirstOrThrow({ where: { role: "admin" } });
    expect(admin.id).toBe(old.id);
    expect(admin.userId).not.toBe(old.userId);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "household.reset" } });
    expect(audit).toMatchObject({ actor: "system", entity: "household" });
    expect(audit.diff).toEqual({ requestedBy });
    // MEAL-3, PHO-5: only the new seed's photo files remain, the recipes' and the library's.
    const plan = demoPlan(TODAY);
    const library = await db.photo.findMany({ where: { source: "immich" }, select: { id: true } });
    expect((await readdir(photoDirectory())).sort()).toEqual(
      [...plan.recipes.map((recipe) => recipe.photoId), ...library.map((photo) => photo.id)].sort(),
    );
    expect(await db.photo.count({ where: { storage: { not: "local" } } })).toBe(0);
    expect(await readUploadFile({ file: upload, storage: "local" })).toBeNull();
    expect(await readImportFile(importFile)).toBeNull();
  });
});
