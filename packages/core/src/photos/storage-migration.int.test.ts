// storage-migration.int.test.ts: the photo_storage and bucket_storage migrations run over every kind of photo an install
// can have, and what their CHECKs then allow as rows move from files here to Immich, a linked household, or a bucket.

// The migrated database has the columns already, so the test takes them away, stores the photos as they were before, and
// runs the whole of both. A CHECK that refused one old row would stop an upgrade with the household's Lantern down.

import { readFileSync } from "node:fs";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { uuidv7 } from "../ids";

const MIGRATIONS = ["20270101035938_photo_storage", "20270101075104_bucket_storage"].map(
  (name) => new URL(`../../prisma/migrations/${name}/migration.sql`, import.meta.url),
);

const db = getDb();
const LINK = uuidv7();

/** A stored photo's columns, over a ready one's, by name as the database has them. */
interface Old {
  readonly source: string;
  readonly source_ref?: string;
  readonly status?: string;
  readonly error?: string;
  readonly hidden?: boolean;
  readonly deleted_at?: Date;
  readonly kind?: string;
  readonly format?: "png";
}

const LEFT = new Date("2026-12-20T12:00:00Z");
const ASSET = "b6f1c8de-7d2a-4f3e-9a51-0c2d3e4f5a6b";

/** Every kind of row there can be, by what it is. */
const OLD = {
  "a synced photo": { source: "immich", source_ref: ASSET },
  "a short video": { source: "immich", source_ref: ASSET, kind: "video" },
  // photo_sources (#653) made each upload and emailed photo one of Immich's, with an asset id no Immich has.
  "an upload from before #653": { source: "immich", source_ref: uuidv7() },
  // That migration left Immich rows that had no reference as they were.
  "an Immich photo without a reference": { source: "immich" },
  "the demo's photo": { source: "immich", source_ref: uuidv7(), format: "png" },
  "the demo's recipe photo": { source: "recipe", format: "png" },
  "a failed photo with no files": {
    source: "immich",
    source_ref: ASSET,
    status: "failed",
    error: "unsupported",
  },
  "a hidden photo, its files deleted": { source: "immich", source_ref: ASSET, hidden: true },
  "a photo that left its albums": { source: "immich", source_ref: ASSET, deleted_at: LEFT },
  "an imported recipe's photo": { source: "recipe", source_ref: "https://kitchen.example/a.jpg" },
  "an avatar or a library copy": { source: "picture" },
  "a relative's photo": { source: "upload" },
  "a link preview's picture": { source: "link", source_ref: "https://shop.example/a.jpg" },
  "a linked photo": { source: "linked", source_ref: uuidv7() },
  "a linked photo whose link is gone": {
    source: "linked",
    source_ref: uuidv7(),
    deleted_at: LEFT,
  },
  "a hidden linked photo whose link is gone": {
    source: "linked",
    source_ref: uuidv7(),
    hidden: true,
    deleted_at: LEFT,
  },
} as const satisfies Record<string, Old>;

const ids = new Map<string, string>();
const WAITING = uuidv7();

/**
 * One of the photos above.
 *
 * @param name - What it is.
 * @returns Its id, as Prisma's filter takes it.
 */
const the = (name: keyof typeof OLD) => ({ id: ids.get(name) ?? "" });

beforeAll(async () => {
  await db.$executeRaw`ALTER TABLE "photo" DROP COLUMN "storage", DROP COLUMN "link_id"`;
  await db.$executeRaw`ALTER TABLE "photo_upload" DROP COLUMN "storage"`;
  await db.$executeRaw`DROP TYPE "photo_storage"`;
  const grandma = await db.uploadLink.create({ data: { name: "Grandma", tokenHash: "hash" } });
  await db.$executeRaw`
    INSERT INTO "photo_upload" ("id", "link_id", "file", "mime_type", "bytes")
    VALUES (${WAITING}::uuid, ${grandma.id}::uuid, ${`${WAITING}.jpg`}, 'image/jpeg', 4)`;
  for (const [name, old] of Object.entries<Old>(OLD)) {
    const id = uuidv7();
    ids.set(name, id);
    await db.$executeRaw`
      INSERT INTO "photo" ("id", "display_key", "thumb_key", "updated_at", "source", "source_ref", "status", "error",
        "hidden", "deleted_at", "kind")
      VALUES (${id}::uuid, ${mediaKey(id, "display", old.format ?? "webp")},
        ${mediaKey(id, "thumb", old.format ?? "webp")}, now(), ${old.source}::photo_source, ${old.source_ref ?? null},
        ${old.status ?? "ready"}::photo_status, ${old.error ?? null}, ${old.hidden ?? false},
        ${old.deleted_at ?? null}, ${old.kind ?? "image"}::photo_kind)`;
  }
  // One statement at a time, since the client prepares each; no comment or text in it holds a semicolon.
  for (const migration of MIGRATIONS) {
    for (const statement of readFileSync(migration, "utf8").split(";\n")) {
      if (/^[A-Z]/m.test(statement)) await db.$executeRawUnsafe(statement);
    }
  }
  await db.link.create({
    data: {
      id: LINK,
      peerLinkId: uuidv7(),
      peerName: "The Garcias",
      peerAddress: "https://garcia.example",
      peerPublicKey: "key",
    },
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("the migrations of photo.storage", () => {
  it("PHO-2: keeps every photo stored before it as a file here", async () => {
    const rows = await db.photo.findMany({ select: { storage: true, linkId: true } });
    expect(rows).toHaveLength(Object.keys(OLD).length);
    expect(new Set(rows.map((row) => row.storage))).toEqual(new Set(["local"]));
    expect(rows.every((row) => row.linkId === null)).toBe(true);
  });

  it("PHO-2: takes a photo or a waiting original in the bucket, and an original nowhere else", async () => {
    await db.photo.update({ where: the("a relative's photo"), data: { storage: "bucket" } });
    const where = { id: WAITING };
    expect((await db.photoUpload.findUniqueOrThrow({ where })).storage).toBe("local");
    await db.photoUpload.update({ where, data: { storage: "bucket" } });
    for (const storage of ["immich", "linked"] as const) {
      await expect(db.photoUpload.update({ where, data: { storage } })).rejects.toThrow(
        "photo_upload_storage_check",
      );
    }
  });

  it("PHO-2: takes an Immich picture only with its asset id, whatever its state", async () => {
    for (const name of [
      "a synced photo",
      "a short video",
      "a failed photo with no files",
      "a hidden photo, its files deleted",
      "a photo that left its albums",
    ] as const) {
      await db.photo.update({ where: the(name), data: { storage: "immich" } });
    }
    await expect(
      db.photo.update({
        where: the("an Immich photo without a reference"),
        data: { storage: "immich" },
      }),
    ).rejects.toThrow("photo_immich_check");
  });

  it("LNK-2: takes a linked picture only with its link, unless it's deleted or failed", async () => {
    const shown = the("a linked photo");
    await expect(db.photo.update({ where: shown, data: { storage: "linked" } })).rejects.toThrow(
      "photo_linked_check",
    );
    await db.photo.update({ where: shown, data: { storage: "linked", linkId: LINK } });
    await db.photo.update({
      where: the("a hidden linked photo whose link is gone"),
      data: { storage: "linked" },
    });
    // An avatar made from a linked photo.
    const avatar = the("an avatar or a library copy");
    await expect(
      db.photo.update({ where: avatar, data: { storage: "linked", linkId: LINK } }),
    ).rejects.toThrow("photo_linked_check");
    await db.photo.update({
      where: avatar,
      data: { storage: "linked", sourceRef: uuidv7(), linkId: LINK },
    });

    // Unlinking: nothing shown may be left naming a household that can no longer be asked.
    await expect(db.link.delete({ where: { id: LINK } })).rejects.toThrow("photo_linked_check");
    await db.photo.update({ where: shown, data: { deletedAt: LEFT } });
    await db.photo.update({ where: avatar, data: { status: "failed" } });
    await db.link.delete({ where: { id: LINK } });
    expect(await db.photo.findUniqueOrThrow({ where: avatar })).toMatchObject({
      storage: "linked",
      linkId: null,
    });
  });
});
