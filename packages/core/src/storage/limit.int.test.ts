// limit.int.test.ts: what the limit on uploaded photos counts, and that uploads at the limit, and two at once, keep to
// it, against a real database and data directory.

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, type Tx } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import type { makeRenditions } from "../images/process";
import { uploadPicture } from "../photos/pictures";
import type { Principal } from "../principal";
import { createUploadLink } from "../uploads/links";
import { receiveUpload } from "../uploads/receive";
import { assertRoom, uploadedBytes } from "./limit";

const db = getDb();
let admin: Principal = { kind: "anonymous" };
let token = "";
let linkId = "";
let env: Record<string, string> = {};

/** What a JPEG starts with, which is all that's judged of one the test's renderer never decodes. */
const JPEG_START = [0xff, 0xd8, 0xff, 0xe0];

/**
 * A photo of a size, as a request's body.
 *
 * @param bytes - How many bytes.
 * @returns The body.
 */
function photo(bytes: number): ReadableStream<Uint8Array> | null {
  const file = new Uint8Array(bytes);
  file.set(JPEG_START);
  return new Response(file).body;
}

/**
 * A renderer whose two renditions take a size together.
 *
 * @param bytes - The size.
 * @returns The renderer.
 */
const rendered =
  (bytes: number): typeof makeRenditions =>
  () =>
    Promise.resolve({
      display: { bytes: new Uint8Array(bytes - 1), width: 1024, height: 768 },
      thumb: { bytes: new Uint8Array(1), width: 480, height: 360 },
    });

/**
 * Uploads an avatar that takes a size.
 *
 * @param bytes - The size.
 * @returns The picture.
 */
const avatar = (bytes: number) =>
  uploadPicture(db, admin, photo(64), { env, render: rendered(bytes) });

/**
 * Sends a relative's photo of a size.
 *
 * @param bytes - The size.
 * @returns The upload.
 */
const relative = (bytes: number) => receiveUpload(db, token, photo(bytes), null, { env });

/**
 * Everything in the photo and upload directories.
 *
 * @returns The names, sorted.
 */
const files = async () =>
  (
    await Promise.all(
      ["photos", "uploads"].map((name) =>
        readdir(path.join(env.APP_DATA_DIR ?? "", name)).catch(() => []),
      ),
    )
  )
    .flat()
    .sort();

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  const made = await createUploadLink(db, admin, { name: "Grandma", expiresInDays: null });
  token = made.token;
  linkId = made.link.id;
});

beforeEach(async () => {
  await db.photoUpload.deleteMany();
  await db.photo.deleteMany();
  if (env.APP_DATA_DIR !== undefined) await rm(env.APP_DATA_DIR, { recursive: true });
  env = {
    APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-limit-")),
    APP_STORAGE_LIMIT_MB: "1",
  };
});

afterAll(async () => {
  await rm(env.APP_DATA_DIR ?? "", { recursive: true, force: true });
  await db.$disconnect();
});

describe("uploadedBytes", () => {
  it("HOST-1: counts the photos people sent, waiting ones included, and nothing else", async () => {
    const row = (data: Partial<Prisma.PhotoUncheckedCreateInput>) => {
      const id = uuidv7();
      return {
        id,
        source: "immich" as const,
        bytes: 100_000,
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
        ...data,
      };
    };
    expect(await uploadedBytes(db)).toBe(0);
    await db.photo.createMany({
      data: [
        row({ source: "picture", uploaded: true, bytes: 1 }),
        row({ source: "recipe", uploaded: true, bytes: 20, storage: "bucket" }),
        row({ source: "upload", uploaded: true, bytes: 300 }),
        // An uploaded photo whose files are gone takes nothing.
        row({ source: "upload", uploaded: true, hidden: true }),
        row({ source: "recipe", uploaded: true, deletedAt: new Date() }),
        // What Lantern fetched or copied itself.
        ...(["immich", "linked", "link", "recipe", "picture"] as const).map((source) =>
          row({ source }),
        ),
      ],
    });
    const upload = (status: "waiting" | "approved" | "declined", bytes: number, extra = {}) => ({
      linkId,
      file: `${uuidv7()}.jpg`,
      mimeType: "image/jpeg",
      status,
      bytes,
      ...extra,
    });
    await db.photoUpload.createMany({
      data: [
        // In the storage bucket, where it takes the same room.
        upload("waiting", 4000, { storage: "bucket" }),
        // Approved, and its file still here until the worker takes it.
        upload("waiting", 50_000, { decidedAt: new Date() }),
        upload("declined", 100_000),
        upload("approved", 100_000, { immichAssetId: "asset-1" }),
      ],
    });
    expect(await uploadedBytes(db)).toBe(54_321);
  });
});

describe("the limit on uploads", () => {
  it("HOST-1: takes an upload that just fits, and refuses the next, leaving nothing of it", async () => {
    await relative(400_000);
    await avatar(600_000);
    expect(await uploadedBytes(db)).toBe(1_000_000);
    const before = await files();
    expect(before).toHaveLength(2);
    await expect(avatar(2)).rejects.toMatchObject({ kind: "conflict", code: "storage_full" });
    await expect(relative(4)).rejects.toMatchObject({ kind: "conflict", code: "storage_full" });
    expect(await files()).toEqual(before);
    expect([await db.photo.count(), await db.photoUpload.count()]).toEqual([1, 1]);
  });

  // With room for some, a photo is only found too large once it's here: its files were written before the check.
  it("HOST-1: removes the files of one too large for the room left, and keeps a smaller one", async () => {
    await relative(900_000);
    const before = await files();
    await expect(avatar(100_001)).rejects.toMatchObject({ code: "storage_full" });
    await expect(relative(100_001)).rejects.toMatchObject({ code: "storage_full" });
    expect(await files()).toEqual(before);
    await avatar(100_000);
  });

  // A connection lost at the wrong moment: the row is there, so an adult will look for the file.
  it("PHO-8: keeps a relative's photo whose row was saved, even when saving it seemed to fail", async () => {
    const lost = new Proxy(db, {
      get: (target, key) =>
        key === "$transaction"
          ? async (run: (tx: Tx) => Promise<unknown>) => {
              await target.$transaction(run);
              throw new Error("The connection was lost.");
            }
          : (Reflect.get(target, key) as unknown),
    });
    await expect(receiveUpload(lost, token, photo(64), null, { env })).rejects.toThrow(/lost/);
    const { file } = await db.photoUpload.findFirstOrThrow();
    expect(await files()).toEqual([file]);
  });

  // Each would find room for itself alone, since neither sees the other's row until it commits. One is held here with its
  // row written and not committed, as the web server has it for a moment, while the other arrives.
  it.each([
    ["a relative's photo", () => relative(600_000)],
    ["an avatar", () => avatar(600_000)],
  ])("HOST-1: keeps %s within the limit beside an upload under way", async (_, send) => {
    const waits = async () => {
      const rows = await db.$queryRaw<unknown[]>`
        SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
      return rows.length > 0;
    };
    const second = await db.$transaction(async (tx) => {
      await assertRoom(tx, 600_000, env);
      await tx.photoUpload.create({
        data: { linkId, file: `${uuidv7()}.jpg`, mimeType: "image/jpeg", bytes: 600_000 },
      });
      const sent = { over: false };
      const sending = send().then(
        () => null,
        (error: unknown) => error,
      );
      void sending.then(() => {
        sent.over = true;
      });
      // Until it waits for the lock, or is over, which it mustn't be yet.
      await vi.waitUntil(async () => sent.over || (await waits()), { timeout: 4000 });
      return { sending, over: sent.over };
    });
    expect(second.over).toBe(false);
    expect(await second.sending).toMatchObject({ code: "storage_full" });
    expect(await uploadedBytes(db)).toBe(600_000);
    expect(await files()).toEqual([]);
  });

  it("HOST-1: refuses before reading what was sent once it's used up, and makes room as soon as one is declined", async () => {
    const { id } = await relative(1_000_000);
    let read = false;
    const unread = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          read = true;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    await expect(receiveUpload(db, token, unread, null, { env })).rejects.toMatchObject({
      code: "storage_full",
    });
    await expect(uploadPicture(db, admin, unread, { env })).rejects.toMatchObject({
      code: "storage_full",
    });
    expect(read).toBe(false);
    await db.photoUpload.update({ where: { id }, data: { status: "declined" } });
    await avatar(1_000_000);
  });

  it("HOST-1: takes any amount without a limit, as a self-hosted install has", async () => {
    env = { APP_DATA_DIR: env.APP_DATA_DIR ?? "" };
    await relative(900_000);
    await avatar(900_000);
    expect(await uploadedBytes(db)).toBe(1_800_000);
  });
});
