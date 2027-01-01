// uploaded-migration.int.test.ts: the photo_uploaded migration's data step: which photos stored before the column are
// taken as sent by people, made here by the code that stores each kind.

// The migrated database has the column already, so the test clears it and runs the step between its markers. An avatar
// someone sent and a picture copied from the library are both `picture` rows without an address, told apart only by what
// their writers leave behind, so the writers themselves are used.

import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { writePhotoFiles } from "../files/photos";
import type { PhotoSource, Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import { uploadRecipePhoto } from "../meals/recipe-photos";
import { pictureFor, uploadPicture } from "../photos/pictures";
import { storePhoto, storeRecipePhoto } from "../photos/store";
import type { Principal } from "../principal";

const MIGRATION = new URL(
  "../../prisma/migrations/20270101032703_photo_uploaded/migration.sql",
  import.meta.url,
);

const db = getDb();
let dataDir = "";
let image: Uint8Array;
let admin: Principal = { kind: "anonymous" };

/**
 * A stored photo, with its files.
 *
 * @param source - Where it came from.
 * @param format - Its files' format: the demo's pictures are the only PNGs.
 * @returns Its id.
 */
async function stored(source: PhotoSource, format: "webp" | "png" = "webp"): Promise<string> {
  const id = uuidv7();
  const [displayKey, thumbKey] = [mediaKey(id, "display", format), mediaKey(id, "thumb", format)];
  await writePhotoFiles(id, [
    { key: displayKey, bytes: new Uint8Array(3) },
    { key: thumbKey, bytes: new Uint8Array(1) },
  ]);
  await db.photo.create({
    data: { id, source, displayKey, thumbKey, width: 640, height: 480, bytes: 4 },
  });
  return id;
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-uploaded-"));
  process.env.APP_DATA_DIR = dataDir;
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  image = new Uint8Array(
    await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c87830" } })
      .jpeg()
      .toBuffer(),
  );
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await db.$disconnect();
});

describe("the photo_uploaded migration", () => {
  it("HOST-1: counts the avatars, recipe photos, and relatives' photos already stored, and nothing Lantern fetched or copied", async () => {
    const body = () => new Response(new Uint8Array(image)).body;
    // A copy whose photo has since gone, so there's nothing to match it with: one older than avatar uploads are, one
    // larger than they're kept at, and one whose times differ.
    const copy = async (data: Prisma.PhotoUncheckedUpdateInput) => {
      const { id } = await uploadPicture(db, admin, body());
      await db.photo.update({ where: { id }, data });
      return id;
    };
    const before = new Date("2026-11-30T12:00:00Z");
    const sent = [
      (await uploadPicture(db, admin, body())).id,
      (await uploadRecipePhoto(db, admin, body())).id,
      await stored("upload"),
    ];
    const rest = [
      await copy({ createdAt: before, sortedAt: before }),
      await copy({ width: 1920, height: 1440 }),
      await copy({ sortedAt: new Date("2026-12-31T12:00:00Z") }),
      await pictureFor(db, await stored("upload")),
      await pictureFor(db, await stored("immich")),
      await stored("recipe", "png"),
      (await storeRecipePhoto(db, image, { sourceRef: "https://kitchen.example/toast.jpg" })).id,
      (await storePhoto(db, image, { source: "link", sourceRef: "https://shop.example/a.jpg" })).id,
      await stored("linked"),
    ];
    const marked = async () =>
      (await db.photo.findMany({ where: { id: { in: [...sent, ...rest] }, uploaded: true } }))
        .map((photo) => photo.id)
        .sort();
    // As they were before the column, for the step to work out.
    await db.photo.updateMany({ data: { uploaded: false } });
    const sql = readFileSync(MIGRATION, "utf8");
    await db.$executeRawUnsafe(
      sql.slice(sql.indexOf("-- data: begin"), sql.indexOf("-- data: end")),
    );
    expect(await marked()).toEqual([...sent].sort());
  });
});
