// bucket.int.test.ts: photos in the storage bucket, against a real database and a fake bucket: exported, copied as a
// picture, hidden, purged, and checked as Lantern starts, with an outage never taken for a missing photo.

import { mediaKey, nowInstant } from "@app/shared";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { exportEverything } from "../export/export";
import { uuidv7 } from "../ids";
import { serveFakeS3, type FakeS3 } from "../integrations/s3/test-support";
import type { Logger } from "../logger";
import { updatePhoto } from "../photos/library";
import { pictureFor } from "../photos/pictures";
import type { Principal } from "../principal";
import { purgeDeleted } from "../purge/purge";
import { checkBucket } from "./bucket-check";
import { PhotosUnreachableError } from "./bucket-store";
import { photoStore } from "./photos";
import { photoName } from "./store";
import { bucketEnv } from "./test-support";

const db = getDb();
const BYTES = Uint8Array.from([1, 2, 3, 4]);
const REFUSED = { status: 403, code: "AccessDenied" };
let admin: Principal;
let fake: FakeS3;

/**
 * A relative's photo whose two renditions are in the bucket.
 *
 * @returns Its id, and its objects' keys, in order.
 */
async function photo(): Promise<{ id: string; keys: string[] }> {
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  const data = { id, displayKey, thumbKey, source: "upload", storage: "bucket" } as const;
  await db.photo.create({ data: { ...data, uploaded: true } });
  const keys = [displayKey, thumbKey].map((key) => `home/photos/${id}/${key}`);
  for (const key of keys) {
    fake.objects.set(key, {
      bytes: BYTES,
      contentType: "image/webp",
      lastModified: nowInstant(),
    });
  }
  return { id, keys };
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "UTC" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
});

beforeEach(async () => {
  await db.photo.deleteMany();
  fake = await serveFakeS3();
  for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
  return () => {
    vi.unstubAllEnvs();
    return fake.close();
  };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("photos in the bucket", () => {
  it("OPS-1: go in the export, which fails during an outage rather than leave them out", async () => {
    const { id } = await photo();
    const { stream } = await exportEverything(db, admin);
    const files = unzipSync(new Uint8Array(await new Response(stream).arrayBuffer()));
    expect(files[photoName(mediaKey(id, "display", "webp"))]).toEqual(BYTES);
    expect(files[photoName(mediaKey(id, "thumb", "webp"))]).toEqual(BYTES);

    fake.failures.push(null, REFUSED);
    const again = await exportEverything(db, admin);
    await expect(new Response(again.stream).arrayBuffer()).rejects.toThrow(PhotosUnreachableError);
  });

  it("PHO-1: are copied here as a picture, and not called unknown during an outage", async () => {
    const { id } = await photo();
    const picture = await db.photo.findUniqueOrThrow({ where: { id: await pictureFor(db, id) } });
    expect(picture).toMatchObject({ source: "picture", storage: "local", uploaded: false });
    expect(await photoStore("local").readWhole(photoName(picture.displayKey))).toEqual(BYTES);

    fake.failures.push(REFUSED, REFUSED);
    await expect(pictureFor(db, id)).rejects.toThrow(PhotosUnreachableError);
  });

  it("PHO-4: are kept aside once hidden or purged, and hidden all the same during an outage", async () => {
    const hidden = await photo();
    await updatePhoto(db, admin, hidden.id, { hidden: true });
    const purged = await photo();
    await db.photo.update({
      where: { id: purged.id },
      data: { deletedAt: new Date("2026-01-01T00:00:00Z") },
    });
    expect(await purgeDeleted(db)).toMatchObject({ libraryPhotos: 1 });
    expect([...fake.objects.keys()].sort()).toEqual(
      [...hidden.keys, ...purged.keys].map((key) => `deleted/${key}`).sort(),
    );

    const stuck = await photo();
    fake.failures.push(REFUSED);
    expect((await updatePhoto(db, admin, stuck.id, { hidden: true })).id).toBe(stuck.id);
    expect(stuck.keys.every((key) => fake.objects.has(key))).toBe(true);
  });
});

describe("checkBucket", () => {
  const error = vi.fn();
  const check = (env?: Record<string, string>) => {
    error.mockClear();
    return checkBucket(() => db, "start-web", { error } as unknown as Logger, env);
  };

  it("PHO-2: lists the bucket once, and only logs and reports one it can't list", async () => {
    vi.stubEnv("APP_TELEMETRY_URL", "https://reports.test");
    await db.household.updateMany({ data: { reportsOn: true, reportsAnsweredAt: new Date() } });
    await check();
    expect(error).not.toHaveBeenCalled();
    expect(await db.reportOutbox.count()).toBe(0);
    expect(fake.requests.map(({ url }) => url)).toEqual([
      expect.stringMatching(/^\/fake-bucket\?list-type=2&prefix=home%2F$/),
    ]);

    fake.failures.push(REFUSED);
    await check();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toHaveProperty("err.code", "s3_unauthorized");
    expect(await db.reportOutbox.findMany()).toMatchObject([
      { kind: "error", body: { report: { name: "S3Error", where: "start-web" } } },
    ]);
  });

  it("PHO-2: tells of photos in a bucket that isn't set any more, and of nothing without any", async () => {
    await check({});
    expect(error).not.toHaveBeenCalled();
    await photo();
    await check({});
    expect(error).toHaveBeenCalledTimes(1);
    error.mockClear();
    // An unreachable database is told of by what needs it, and a household without a bucket shouldn't look for one.
    const broken = () => {
      throw new Error("No database.");
    };
    await checkBucket(broken, "start-web", { error } as unknown as Logger, {});
    expect(error).not.toHaveBeenCalled();
  });
});
