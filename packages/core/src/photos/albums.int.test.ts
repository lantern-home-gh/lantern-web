// albums.int.test.ts: photo albums against a real database: the chosen Immich albums listed by name after Recently
// added, for everyone in the household, each with its count of shown photos and its newest one as its cover.

import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { uuidv7 } from "../ids";
import type { Principal } from "../principal";
import { listAlbums } from "./albums";
import { listPhotos } from "./library";

const db = getDb();
const display: Principal = {
  kind: "device",
  deviceId: "display-1",
  permissions: { editEvents: true, editLists: true },
};
const people: Record<"adult" | "child" | "contributor", Principal> = {
  adult: { kind: "anonymous" },
  child: { kind: "anonymous" },
  contributor: { kind: "anonymous" },
};

beforeAll(async () => {
  for (const role of ["adult", "child", "contributor"] as const) {
    const member = await db.member.create({ data: { name: role, color: "coral", role } });
    people[role] = { kind: "user", userId: `user-${role}`, memberId: member.id, role };
  }
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A ready library photo from Immich.
 *
 * @param sortedAt - Where it stands in the library.
 * @param extra - When it was added, and whether it is hidden.
 * @param extra.createdAt - When it was added; now by default.
 * @param extra.hidden - Hidden from every screen.
 * @returns Its id.
 */
async function photo(
  sortedAt: string,
  extra: { createdAt?: Date; hidden?: boolean } = {},
): Promise<string> {
  const id = uuidv7();
  await db.photo.create({
    data: {
      id,
      source: "immich",
      sourceRef: `asset-${id}`,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
      sortedAt: new Date(sortedAt),
      createdAt: extra.createdAt ?? new Date(),
      hidden: extra.hidden ?? false,
    },
  });
  return id;
}

/**
 * A chosen Immich album holding the given photos.
 *
 * @param name - Its name.
 * @param photoIds - Its photos.
 * @returns Its id.
 */
async function album(name: string, photoIds: readonly string[]): Promise<string> {
  const { id } = await db.album.create({ data: { name, immichAlbumId: uuidv7() } });
  await db.albumPhoto.createMany({ data: photoIds.map((photoId) => ({ albumId: id, photoId })) });
  return id;
}

describe("listAlbums", () => {
  it("PHO-5, APP-5: lists Recently added, then the albums by name, the same for everyone, the contributor and a display too", async () => {
    const older = await photo("2031-05-01T09:00:00Z");
    const newer = await photo("2031-06-01T09:00:00Z");
    const hidden = await photo("2031-07-01T09:00:00Z", { hidden: true });
    const garden = await album("garden", [older, newer, hidden]);
    await album("Beach", []);
    const gone = await album("Gone", [older]);
    await db.album.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    for (const principal of [people.adult, people.child, people.contributor, display]) {
      const albums = await listAlbums(db, principal);
      expect(albums.map((entry) => [entry.kind, entry.name, entry.shareable])).toEqual([
        ["recent", "", false],
        ["album", "Beach", true],
        ["album", "garden", true],
      ]);
      // A hidden photo counts for nobody and is no one's cover.
      expect(albums.find((entry) => entry.id === garden)).toMatchObject({
        count: 2,
        coverUrl: `/api/v1/media/${mediaKey(newer, "thumb", "webp")}`,
      });
    }
    const page = await listPhotos(db, people.contributor, { limit: 10, album: garden });
    expect(page.photos.map((entry) => entry.id)).toEqual([newer, older]);
  });

  it("PHO-5: Recently added holds the photos added in the last 30 days, and an album that isn't live is a 404", async () => {
    const recent = await photo("2020-01-01T09:00:00Z");
    const old = await photo("2020-01-02T09:00:00Z", {
      createdAt: new Date("2020-01-02T09:00:00Z"),
    });
    const page = await listPhotos(db, people.contributor, { limit: 100, album: "recent" });
    expect(page.photos.map((entry) => entry.id)).toContain(recent);
    expect(page.photos.map((entry) => entry.id)).not.toContain(old);
    await expect(
      listPhotos(db, people.child, { limit: 10, album: uuidv7() }),
    ).rejects.toMatchObject({ kind: "not_found" });
  });
});
