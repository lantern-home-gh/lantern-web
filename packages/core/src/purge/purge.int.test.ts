// purge.int.test.ts: the daily purge against a real database and data directory, with "now" fixed: each rule removes
// what it should and keeps what it must.

// Rows soft-deleted 31 days ago go, 29 days ago stay; a deleted recipe keeps its row but loses its photo after 30 days;
// a deleted product, a deleted library photo, and a deleted album (not its photos) go after 30 days too; a recipe
// photo nothing links goes after a day; photo files without a row and half-written files go after an hour, and a
// photo being written (files first) stays; a hidden Immich photo's row stays for good, its files gone.

import { mkdir, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { Temporal, mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import { photoDirectory, resolvePhotoPath, writePhotoFiles } from "../files/photos";
import { purgeDeleted } from "./purge";
import { addTestEntry } from "../budget/test-support";

const db = getDb();
const now = Temporal.Instant.from("2031-06-15T03:40:00Z");
// An instant has no calendar, so days count as 24 hours here, as the purge counts them.
const ago = ({
  days = 0,
  hours = 0,
  minutes = 0,
}: {
  days?: number;
  hours?: number;
  minutes?: number;
}) => fromInstant(now.subtract({ hours: days * 24 + hours, minutes }));
const ids = {
  oldPhoto: "0190f3a0-0000-7000-8000-0000000000a1",
  keptPhoto: "0190f3a0-0000-7000-8000-0000000000a2",
  loosePhoto: "0190f3a0-0000-7000-8000-0000000000a3",
  newLoosePhoto: "0190f3a0-0000-7000-8000-0000000000a4",
  stray: "0190f3a0-0000-7000-8000-0000000000a5",
  writing: "0190f3a0-0000-7000-8000-0000000000a6",
  libraryGone: "0190f3a0-0000-7000-8000-0000000000a7",
  libraryKept: "0190f3a0-0000-7000-8000-0000000000a8",
  linkGone: "0190f3a0-0000-7000-8000-0000000000b1",
  linkKept: "0190f3a0-0000-7000-8000-0000000000b2",
};

/**
 * A recipe photo, or a link preview's, with its files on disk.
 *
 * @param id - Its id.
 * @param createdAt - When it was made.
 * @param source - Which it is.
 * @returns Resolves once both exist.
 */
async function photo(
  id: string,
  createdAt: Date,
  source: "recipe" | "link" = "recipe",
): Promise<void> {
  await db.photo.create({
    data: {
      id,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
      width: 10,
      height: 10,
      source,
      createdAt,
    },
  });
  await writePhotoFiles(id, [{ key: mediaKey(id, "thumb", "webp"), bytes: new Uint8Array(1) }]);
}

/**
 * Sets a file's or directory's modification time.
 *
 * @param file - Its path.
 * @param at - The time.
 * @returns Resolves once set.
 */
const touch = (file: string, at: Date) => utimes(file, at, at);

beforeAll(async () => {
  const list = await db.list.create({
    data: {
      name: "Old",
      color: "lime",
      icon: "🛒",
      type: "grocery",
      sortOrder: 0,
      deletedAt: ago({ days: 31 }),
    },
  });
  const kept = await db.list.create({
    data: { name: "Kept", color: "lime", icon: "🛒", type: "grocery", sortOrder: 1 },
  });
  await db.listItem.createMany({
    data: [
      { listId: kept.id, text: "old item", sortOrder: 0, deletedAt: ago({ days: 31 }) },
      { listId: kept.id, text: "recent item", sortOrder: 1, deletedAt: ago({ days: 29 }) },
      { listId: kept.id, text: "live item", sortOrder: 2 },
      { listId: list.id, text: "item of an old list", sortOrder: 0 },
    ],
  });
  // LST-13: a comment deleted a month and more ago goes while its item stays; one deleted since, and a live one, stay.
  const live = await db.listItem.findFirstOrThrow({ where: { text: "live item" } });
  await db.listItemComment.createMany({
    data: [
      { listItemId: live.id, text: "old comment", deletedAt: ago({ days: 31 }) },
      { listItemId: live.id, text: "recent comment", deletedAt: ago({ days: 29 }) },
      { listItemId: live.id, text: "live comment" },
    ],
  });
  // A link preview's picture goes once its comment is deleted, and stays while the comment does.
  await photo(ids.linkGone, ago({ days: 2 }), "link");
  await photo(ids.linkKept, ago({ days: 2 }), "link");
  const preview = async (text: string, photoId: string) => {
    const comment = await db.listItemComment.findFirstOrThrow({ where: { text } });
    await db.listCommentLink.create({
      data: { commentId: comment.id, position: 0, url: "https://shop.example/", photoId },
    });
  };
  await preview("recent comment", ids.linkGone);
  await preview("live comment", ids.linkKept);
  // LST-10: merged and deleted products are soft-deleted, and nothing names them once gone.
  await db.product.createMany({
    data: [
      { name: "old product", deletedAt: ago({ days: 31 }) },
      { name: "recent product", deletedAt: ago({ days: 29 }) },
      { name: "live product" },
    ],
  });
  // BUD-3: deleted transactions, a month and more ago and not quite, and their shares.
  const payer = await db.member.create({ data: { name: "Pat", color: "coral", role: "adult" } });
  const fees = await db.budgetCategory.create({ data: { kind: "expense", name: "Fees" } });
  for (const [note, days] of [
    ["old transaction", 31],
    ["recent transaction", 29],
  ] as const) {
    await addTestEntry(
      db,
      {
        date: new Date("2031-01-01"),
        amount: 100n,
        note,
        paidByMemberId: payer.id,
        deletedAt: ago({ days }),
      },
      [
        {
          memberId: payer.id,
          categoryId: fees.id,
          amount: 100n,
          addedByMemberId: payer.id,
        },
      ].flat(),
    );
  }
  const slot = await db.mealSlot.create({ data: { kind: "dinner", color: "coral", sortOrder: 0 } });
  await db.mealEntry.createMany({
    data: [
      {
        date: new Date("2031-05-01T00:00:00Z"),
        slotId: slot.id,
        freeText: "old",
        deletedAt: ago({ days: 31 }),
      },
      {
        date: new Date("2031-05-02T00:00:00Z"),
        slotId: slot.id,
        freeText: "recent",
        deletedAt: ago({ days: 29 }),
      },
      { date: new Date("2031-05-03T00:00:00Z"), slotId: slot.id, freeText: "live" },
    ],
  });
  await photo(ids.oldPhoto, ago({ days: 60 }));
  await photo(ids.keptPhoto, ago({ days: 60 }));
  await db.recipe.create({
    data: {
      title: "Deleted long ago",
      servings: 2,
      photoId: ids.oldPhoto,
      deletedAt: ago({ days: 31 }),
    },
  });
  await db.recipe.create({
    data: {
      title: "Deleted lately",
      servings: 2,
      photoId: ids.keptPhoto,
      deletedAt: ago({ days: 29 }),
    },
  });
  await photo(ids.loosePhoto, ago({ hours: 25 }));
  await photo(ids.newLoosePhoto, ago({ hours: 23 }));
  // Library photos: one deleted 31 days ago, one 29.
  for (const [id, days] of [
    [ids.libraryGone, 31],
    [ids.libraryKept, 29],
  ] as const) {
    await db.photo.create({
      data: {
        id,
        source: "immich",
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
        deletedAt: ago({ days }),
      },
    });
  }
  // Albums: one deleted 31 days ago, holding the kept photo, which stays; one deleted 29 days ago.
  await db.album.create({
    data: {
      name: "Old album",
      deletedAt: ago({ days: 31 }),
      photos: { create: { photoId: ids.keptPhoto } },
    },
  });
  await db.album.create({ data: { name: "Recent album", deletedAt: ago({ days: 29 }) } });
  // Files with no row: one left an hour and more, one a photo being written right now.
  await writePhotoFiles(ids.stray, [
    { key: mediaKey(ids.stray, "thumb", "webp"), bytes: new Uint8Array(1) },
  ]);
  await touch(path.join(photoDirectory(), ids.stray), ago({ hours: 2 }));
  await writePhotoFiles(ids.writing, [
    { key: mediaKey(ids.writing, "thumb", "webp"), bytes: new Uint8Array(1) },
  ]);
  await touch(path.join(photoDirectory(), ids.writing), ago({ minutes: 10 }));
  // Half-written files in a kept photo's folder: an old one and a fresh one.
  const folder = path.dirname(resolvePhotoPath(mediaKey(ids.keptPhoto, "thumb", "webp")));
  await writeFile(path.join(folder, "old.partial"), "x");
  await touch(path.join(folder, "old.partial"), ago({ hours: 2 }));
  await writeFile(path.join(folder, "fresh.partial"), "x");
  await touch(path.join(folder, "fresh.partial"), ago({ minutes: 5 }));
  // AI-2: an import from over a month ago goes; one from yesterday stays.
  await db.aiImport.create({
    data: { inputType: "text", input: "Old newsletter", createdAt: ago({ days: 31 }) },
  });
  await db.aiImport.create({
    data: { inputType: "text", input: "New newsletter", createdAt: ago({ days: 1 }) },
  });
});

afterAll(async () => {
  await db.$disconnect();
});

// A removal that fails for one photo alone: no file mode stops root, whom tests run as in Docker.
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return { ...fs, rm: vi.fn(fs.rm) };
});

describe("purgeDeleted", () => {
  it("OPS-1: removes what each rule covers, and keeps what it must", async () => {
    const counts = await purgeDeleted(db, { now });
    expect(counts).toEqual({
      budgetMerchants: 0,
      listItems: 1,
      listComments: 1,
      lists: 1,
      mealEntries: 1,
      products: 1,
      budgetEntries: 1,
      recipePhotos: 1,
      unreferencedPhotos: 1,
      pictures: 0,
      linkPictures: 1,
      libraryPhotos: 1,
      albums: 1,
      pushReminders: 0,
      replacedSubscriptions: 0,
      aiImports: 1,
      importReads: 0,
      strayDirectories: 1,
      partialFiles: 1,
      importFiles: 0,
      receipts: 0,
    });
    expect(
      (await db.listItem.findMany({ select: { text: true }, orderBy: { text: "asc" } })).map(
        (row) => row.text,
      ),
    ).toEqual(["live item", "recent item"]);
    expect(
      (await db.listItemComment.findMany({ select: { text: true }, orderBy: { text: "asc" } })).map(
        (row) => row.text,
      ),
    ).toEqual(["live comment", "recent comment"]);
    expect(
      (await db.budgetEntry.findMany({ select: { note: true } })).map((row) => row.note),
    ).toEqual(["recent transaction"]);
    expect(await db.budgetShare.count()).toBe(1);
    expect((await db.list.findMany({ select: { name: true } })).map((row) => row.name)).toEqual([
      "Kept",
    ]);
    expect(
      (
        await db.mealEntry.findMany({ select: { freeText: true }, orderBy: { freeText: "asc" } })
      ).map((row) => row.freeText),
    ).toEqual(["live", "recent"]);
    expect(
      (await db.product.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map(
        (row) => row.name,
      ),
    ).toEqual(["live product", "recent product"]);
    // Recipes keep their rows; the one deleted long ago has lost its photo, the other kept it.
    const recipes = await db.recipe.findMany({
      select: { title: true, photoId: true },
      orderBy: { title: "asc" },
    });
    expect(recipes).toEqual([
      { title: "Deleted lately", photoId: ids.keptPhoto },
      { title: "Deleted long ago", photoId: null },
    ]);
    expect(
      (await db.photo.findMany({ select: { id: true }, orderBy: { id: "asc" } })).map(
        (row) => row.id,
      ),
    ).toEqual([ids.keptPhoto, ids.newLoosePhoto, ids.libraryKept, ids.linkKept]);
    const folders = (await readdir(photoDirectory())).sort();
    expect(folders).toEqual([ids.keptPhoto, ids.newLoosePhoto, ids.writing, ids.linkKept].sort());
    const kept = path.dirname(resolvePhotoPath(mediaKey(ids.keptPhoto, "thumb", "webp")));
    expect((await readdir(kept)).sort()).toEqual(
      ["fresh.partial", mediaKey(ids.keptPhoto, "thumb", "webp")].sort(),
    );
    expect((await stat(path.join(photoDirectory(), ids.writing))).isDirectory()).toBe(true);
    expect((await db.album.findMany({ select: { name: true } })).map((row) => row.name)).toEqual([
      "Recent album",
    ]);
  });

  it("finds nothing more the second time", async () => {
    expect(Object.values(await purgeDeleted(db, { now })).every((count) => count === 0)).toBe(true);
  });

  // PHO-4: a hide outlasts the photo's time out of the library, so the row that remembers it is never purged.
  it("PHO-4: keeps a hidden Immich photo's row however long ago it left, and purges any other's", async () => {
    const hidden = "0190f3a0-0000-7000-8000-0000000000c1";
    const shown = "0190f3a0-0000-7000-8000-0000000000c2";
    for (const [id, isHidden] of [
      [hidden, true],
      [shown, false],
    ] as const) {
      await db.photo.create({
        data: {
          id,
          source: "immich",
          sourceRef: `asset-${id}`,
          hidden: isHidden,
          displayKey: mediaKey(id, "display", "webp"),
          thumbKey: mediaKey(id, "thumb", "webp"),
          deletedAt: ago({ hours: 40 * 24 }),
        },
      });
    }
    await purgeDeleted(db, { now });
    expect(await db.photo.findUnique({ where: { id: hidden } })).not.toBeNull();
    expect(await db.photo.findUnique({ where: { id: shown } })).toBeNull();
  });

  // #1209: hiding deletes a photo's files; those hidden before it did, and any a failed delete left, go here.
  it("PHO-4: removes a hidden photo's files and keeps its row", async () => {
    const id = "0190f3a0-0000-7000-8000-0000000000c3";
    await db.photo.create({
      data: {
        id,
        source: "immich",
        sourceRef: `asset-${id}`,
        hidden: true,
        status: "ready",
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
      },
    });
    await writePhotoFiles(id, [{ key: mediaKey(id, "thumb", "webp"), bytes: new Uint8Array(1) }]);
    await touch(path.join(photoDirectory(), id), ago({ hours: 2 }));
    expect(await purgeDeleted(db, { now })).toMatchObject({ strayDirectories: 1 });
    expect(await stat(path.join(photoDirectory(), id)).catch(() => null)).toBeNull();
    expect(await db.photo.findUnique({ where: { id } })).toMatchObject({ hidden: true });
  });

  // One file that wouldn't go ended the run, so everything after it waited for another night, and the next one too.
  it("PHO-4: goes on past files it can't remove, and takes them once it can", async () => {
    const [stuck, free] = [
      "0190f3a0-0000-7000-8000-0000000000d1",
      "0190f3a0-0000-7000-8000-0000000000d2",
    ];
    for (const id of [stuck, free]) await photo(id, ago({ days: 2 }));
    const imports = path.join(process.env.APP_DATA_DIR ?? "", "imports");
    await mkdir(imports, { recursive: true });
    await writeFile(path.join(imports, `${stuck}.pdf`), "x");
    await touch(path.join(imports, `${stuck}.pdf`), ago({ days: 2 }));
    const { rm: remove } =
      await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(rm).mockImplementation((target, options) =>
      String(target).includes(path.join("photos", stuck))
        ? Promise.reject(new Error("EBUSY: resource busy"))
        : remove(target, options),
    );
    const there = async (id: string) =>
      (await stat(path.join(photoDirectory(), id)).catch(() => null)) !== null;
    // The row goes, and the sweep that follows can't take its files either.
    expect(await purgeDeleted(db, { now })).toMatchObject({
      unreferencedPhotos: 2,
      strayDirectories: 0,
      importFiles: 1,
    });
    expect([await there(stuck), await there(free)]).toEqual([true, false]);
    vi.mocked(rm).mockImplementation(remove);
    expect(await purgeDeleted(db, { now })).toMatchObject({ strayDirectories: 1 });
    expect(await there(stuck)).toBe(false);
  });

  // A slow removal leaves time for a photo to be written into a folder the sweep had already found old.
  it("PHO-4: looks at each folder's age as its turn comes, not before the first goes", async () => {
    const folders = ["e1", "e2"].map((end) => `0190f3a0-0000-7000-8000-0000000000${end}`);
    for (const id of folders) {
      await writePhotoFiles(id, [{ key: mediaKey(id, "thumb", "webp"), bytes: new Uint8Array(1) }]);
      await touch(path.join(photoDirectory(), id), ago({ hours: 2 }));
    }
    const { rm: remove } =
      await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(rm).mockImplementation(async (target, options) => {
      await remove(target, options);
      for (const id of folders) {
        await touch(path.join(photoDirectory(), id), ago({ hours: 0 })).catch(() => undefined);
      }
    });
    expect(await purgeDeleted(db, { now })).toMatchObject({ strayDirectories: 1 });
    vi.mocked(rm).mockImplementation(remove);
  });
});
