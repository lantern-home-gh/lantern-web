// library.int.test.ts: the photo library against a real database: a page is newest first by sorted_at (or when added)
// then id, pages follow on, and each principal sees and hides only what the permission table gives them.

// Who sees what: ready photos for everyone, never a hidden one, a recipe's photo, or a deleted one. Hiding is an
// adult's, audited, and for good: it deletes the photo's files (#1209).

import { stat } from "node:fs/promises";
import path from "node:path";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { photoDirectory, writePhotoFiles } from "../files/photos";
import { brokenDataDir } from "../files/test-support";
import type { Principal } from "../principal";
import { listPhotos, updatePhoto } from "./library";

const db = getDb();
const display: Principal = {
  kind: "device",
  deviceId: "display-1",
  permissions: { editEvents: true, editLists: true },
};
const people: Record<"admin" | "adult" | "child" | "contributor", Principal> = {
  admin: { kind: "anonymous" },
  adult: { kind: "anonymous" },
  child: { kind: "anonymous" },
  contributor: { kind: "anonymous" },
};
const began = Date.now();

/** The photos, by name, each with its own id ending in its number. */
const ids = {
  beach: "0190f3a0-0000-7000-8000-0000000000c1",
  garden: "0190f3a0-0000-7000-8000-0000000000c2",
  failed: "0190f3a0-0000-7000-8000-0000000000c4",
  hidden: "0190f3a0-0000-7000-8000-0000000000c5",
  recipe: "0190f3a0-0000-7000-8000-0000000000c6",
  deleted: "0190f3a0-0000-7000-8000-0000000000c7",
  immich: "0190f3a0-0000-7000-8000-0000000000c8",
};

beforeAll(async () => {
  for (const role of ["admin", "adult", "child", "contributor"] as const) {
    const member = await db.member.create({ data: { name: role, color: "coral", role } });
    people[role] = { kind: "user", userId: `user-${role}`, memberId: member.id, role };
  }
  const photo = (
    id: string,
    sortedAt: string,
    extra: {
      source?: "immich" | "recipe";
      status?: "ready" | "failed";
      hidden?: boolean;
      deleted?: boolean;
      /** When it was added, as minutes before the test began; by default, when the row was made. */
      addedMinutesAgo?: number;
    } = {},
  ) =>
    db.photo.create({
      data: {
        id,
        source: extra.source ?? "immich",
        status: extra.status ?? "ready",
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
        sortedAt: new Date(sortedAt),
        hidden: extra.hidden ?? false,
        deletedAt: extra.deleted === true ? new Date(sortedAt) : null,
        ...(extra.addedMinutesAgo === undefined
          ? {}
          : { createdAt: new Date(began - extra.addedMinutesAgo * 60_000) }),
      },
    });
  // Added in another order than taken: the garden, taken first, was added last of the three a child sees.
  await photo(ids.beach, "2031-07-04T12:00:00Z", { addedMinutesAgo: 3 });
  await photo(ids.garden, "2031-06-01T09:00:00Z", { addedMinutesAgo: 1 });
  await photo(ids.failed, "2031-08-02T09:00:00Z", { status: "failed" });
  await photo(ids.hidden, "2031-05-01T09:00:00Z", { hidden: true });
  await photo(ids.recipe, "2031-09-01T09:00:00Z", { source: "recipe" });
  await photo(ids.deleted, "2031-09-02T09:00:00Z", { deleted: true });
  // The same moment as the beach: the id breaks the tie, the larger first.
  await photo(ids.immich, "2031-07-04T12:00:00Z", { addedMinutesAgo: 2 });
});

afterAll(async () => {
  await db.$disconnect();
});

const names = (photos: readonly { id: string }[]) =>
  photos.map((photo) => Object.entries(ids).find(([, id]) => id === photo.id)?.[0]);

describe("listPhotos", () => {
  // #1209: adults saw hidden photos, marked, and their tiles looked broken, since the media route refuses a hidden one.
  it("PHO-4: lists the ready photos newest first, never a hidden one, for everyone", async () => {
    const seen = async (principal: Principal) =>
      names((await listPhotos(db, principal, { limit: 50 })).photos);
    // A photo that failed to render is seen by nobody, and a hidden one has no files left to show.
    for (const principal of [people.admin, people.adult, people.child, display]) {
      expect(await seen(principal)).toEqual(["immich", "beach", "garden"]);
    }
    // The contributor reads the library as a display does (APP-5, #656).
    expect(await seen(people.contributor)).toEqual(["immich", "beach", "garden"]);
  });

  it("pages on from the last photo seen, and starts over after one deleted since", async () => {
    const first = await listPhotos(db, people.child, { limit: 2 });
    expect([names(first.photos), first.next]).toEqual([["immich", "beach"], ids.beach]);
    const second = await listPhotos(db, people.child, { after: first.next ?? undefined, limit: 2 });
    expect([names(second.photos), second.next]).toEqual([["garden"], null]);
    const gone = await listPhotos(db, people.child, { after: ids.deleted, limit: 1 });
    expect(names(gone.photos)).toEqual(["immich"]);
  });

  // Home's photos card reads Recently added by when photos were added. Sorting a page cut by when they were taken
  // would never reach a photo taken long ago but added today, behind a full page of newer ones.
  it("DASH-1: by when added, cuts each page by it too, Recently added's as well, the latest added first", async () => {
    const added = async (page: { after?: string; limit: number; album?: string }) =>
      listPhotos(db, people.child, { ...page, order: "added" });
    const first = await added({ limit: 1 });
    expect([names(first.photos), first.next]).toEqual([["garden"], ids.garden]);
    const rest = await added({ after: first.next ?? undefined, limit: 2 });
    expect([names(rest.photos), rest.next]).toEqual([["immich", "beach"], null]);
    expect(names((await added({ limit: 50, album: "recent" })).photos)).toEqual([
      "garden",
      "immich",
      "beach",
    ]);
  });
});

describe("updatePhoto", () => {
  it("PHO-4: lets adults hide a photo for good, deleting its files, audited once, and nobody else", async () => {
    await writePhotoFiles(ids.beach, [
      { key: mediaKey(ids.beach, "display", "webp"), bytes: new Uint8Array(1) },
      { key: mediaKey(ids.beach, "thumb", "webp"), bytes: new Uint8Array(1) },
    ]);
    await expect(updatePhoto(db, people.adult, ids.beach, { hidden: true })).resolves.toMatchObject(
      {
        hidden: true,
      },
    );
    expect(await stat(path.join(photoDirectory(), ids.beach)).catch(() => null)).toBeNull();
    // Hiding it again changes nothing, and finds no files to delete.
    await updatePhoto(db, people.adult, ids.beach, { hidden: true });
    const actions = await db.auditLog.findMany({
      where: { entityId: ids.beach },
      select: { action: true },
      orderBy: { createdAt: "asc" },
    });
    expect(actions.map((entry) => entry.action)).toEqual(["photo.hide"]);
    for (const principal of [people.child, people.contributor, display]) {
      await expect(updatePhoto(db, principal, ids.beach, { hidden: true })).rejects.toMatchObject({
        kind: "forbidden",
      });
    }
  });

  it("PHO-4: hides a photo whose files can't be removed, and leaves them for the purge", async () => {
    const env = await brokenDataDir();
    await expect(
      updatePhoto(db, people.adult, ids.garden, { hidden: true }, env),
    ).resolves.toMatchObject({ hidden: true });
  });

  // #1376: the photo was read outside the hiding's transaction and updated by id, so a hide racing the sync's swap of a
  // file replaced in Immich landed on the row that left, and the new row stayed visible.
  it("PHO-4: answers 404 for a photo the sync replaces while the hiding waits, hiding nothing", async () => {
    const swapped = "0190f3a0-0000-7000-8000-0000000000d1";
    await db.photo.create({
      data: {
        id: swapped,
        source: "immich",
        status: "ready",
        displayKey: mediaKey(swapped, "display", "webp"),
        thumbKey: mediaKey(swapped, "thumb", "webp"),
      },
    });
    // The swap, as the sync makes it: the old row locked and deleted softly, held open until the hide waits for it.
    // The hide starts outside the swap's callback, since a Prisma transaction begun inside it waits for it to end.
    const isLocked = Promise.withResolvers<undefined>();
    const committing = Promise.withResolvers<undefined>();
    const swap = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM photo WHERE id = ${swapped}::uuid FOR UPDATE`;
      await tx.photo.update({ where: { id: swapped }, data: { deletedAt: new Date() } });
      isLocked.resolve(undefined);
      await committing.promise;
    });
    await isLocked.promise;
    const hiding = updatePhoto(db, people.adult, swapped, { hidden: true }).catch(
      (error: unknown) => error,
    );
    for (let tries = 0; tries < 100; tries += 1) {
      const [waiting] = await db.$queryRaw<[{ count: bigint }]>`
        SELECT count(*) AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (waiting.count > 0n) break;
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
    }
    committing.resolve(undefined);
    await swap;
    expect(await hiding).toMatchObject({ kind: "not_found" });
    expect(await db.photo.findUniqueOrThrow({ where: { id: swapped } })).toMatchObject({
      hidden: false,
    });
  });

  it("answers 404 for a recipe's photo and a deleted one", async () => {
    for (const id of [ids.recipe, ids.deleted]) {
      await expect(updatePhoto(db, people.admin, id, { hidden: true })).rejects.toMatchObject({
        kind: "not_found",
      });
    }
  });
});
