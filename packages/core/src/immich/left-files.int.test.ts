// left-files.int.test.ts: unlinking an album and disconnecting Immich stand when the photos' files can't be removed: by
// then the photos have left, and an admin told of a failure would look for an album or a connection that's gone.

import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getDb } from "../db";
import { brokenDataDir } from "../files/test-support";
import { uuidv7 } from "../ids";
import type { Principal } from "../principal";
import { unlinkImmichAlbum } from "./albums";
import { disconnectImmich } from "./connection";

const db = getDb();
let admin: Principal;
const TRIP = uuidv7();
const BEACH = uuidv7();
/** The one photo of each album, by the album's id in Immich. */
const photos = { [TRIP]: uuidv7(), [BEACH]: uuidv7() };

beforeAll(async () => {
  const member = await db.member.create({ data: { name: "Alex", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-admin", memberId: member.id, role: "admin" };
  await db.immichServer.create({
    data: { address: "http://immich.local", apiKeyEncrypted: "sealed", serverVersion: "3.0.0" },
  });
  for (const [album, id] of Object.entries(photos)) {
    await db.album.create({
      data: {
        name: album,
        immichAlbumId: album,
        photos: {
          create: {
            photo: {
              create: {
                id,
                source: "immich",
                sourceRef: id,
                displayKey: mediaKey(id, "display", "webp"),
                thumbKey: mediaKey(id, "thumb", "webp"),
              },
            },
          },
        },
      },
    });
  }
});

afterAll(async () => {
  await db.$disconnect();
});

it("PHO-1: unlinks and disconnects when the photos' files can't be removed", async () => {
  const env = await brokenDataDir();
  const left = async () =>
    (await db.photo.findMany({ where: { deletedAt: { not: null } } })).map((photo) => photo.id);
  await unlinkImmichAlbum(db, admin, TRIP, env);
  expect(await left()).toEqual([photos[TRIP]]);
  await disconnectImmich(db, admin, env);
  expect((await left()).sort()).toEqual(Object.values(photos).sort());
  expect(await db.immichServer.count()).toBe(0);
});
