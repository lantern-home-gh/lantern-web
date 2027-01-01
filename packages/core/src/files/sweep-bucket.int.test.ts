// sweep-bucket.int.test.ts: the nightly clean-up of a fake bucket, against a real database: what goes to deleted/, and
// every way it could take a photo somebody still has: a wrong database, a wrong bucket, a broken listing, or bad timing.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey, nowInstant } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import { serveFakeS3, type FakeS3 } from "../integrations/s3/test-support";
import { updatePhoto } from "../photos/library";
import { openMedia } from "../photos/media";
import type { Principal } from "../principal";
import { approveUpload, runUploadApproval } from "../uploads/decide";
import { diskStore } from "./disk-store";
import { moveUploads } from "./move-to-bucket";
import { writePhotoFiles } from "./photos";
import { uploadName } from "./store";
import { sweepBucket } from "./sweep-bucket";
import { bucketEnv } from "./test-support";

const db = getDb();
const MARKER = "home/lantern-household";
const REFUSED = { status: 403, code: "AccessDenied" };
const BYTES = Uint8Array.from([1, 2, 3, 4]);
let admin: Principal;
let household = "";
let linkId = "";
let fake: FakeS3;

const put = (key: string, hoursOld = 48, bytes: Uint8Array = BYTES) =>
  fake.objects.set(key, {
    bytes,
    contentType: "image/webp",
    lastModified: nowInstant().subtract({ hours: hoursOld }),
  });
const mark = (text: string) => put(MARKER, 48, new TextEncoder().encode(text));

// A new photo's id, its keys, and its objects', none of them anywhere yet.
function naming() {
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  const objects = [displayKey, thumbKey].map((key) => `home/photos/${id}/${key}`);
  return { id, displayKey, thumbKey, objects };
}

// How old files are unless a test says: enough to go, for ones a row let go and ones without a row.
const OLD = 48;
const OLD_UNKNOWN = 31 * 24;

/**
 * A photo whose files are in the bucket.
 *
 * @param data - What its row says beyond a family photo that has moved there; null for one without a row.
 * @param hoursOld - How old its files are.
 * @returns Its objects' keys.
 */
async function photo(
  data: Partial<Prisma.PhotoUncheckedCreateInput> | null = {},
  hoursOld = data === null ? OLD_UNKNOWN : OLD,
): Promise<string[]> {
  const { objects, ...row } = naming();
  for (const key of objects) put(key, hoursOld);
  if (data !== null) {
    await db.photo.create({
      data: { ...row, source: "upload", storage: "bucket", uploaded: true, ...data },
    });
  }
  return objects;
}

/**
 * A relative's original in the bucket.
 *
 * @param data - What its row says beyond one that waits there; null for one without a row.
 * @returns Its object's key.
 */
async function original(
  data: Partial<Prisma.PhotoUploadUncheckedCreateInput> | null = {},
): Promise<string> {
  const id = uuidv7();
  const file = `${id}.heic`;
  put(`home/uploads/${file}`, data === null ? OLD_UNKNOWN : OLD);
  if (data !== null) {
    const row = { id, linkId, file, mimeType: "image/heic", bytes: 4, storage: "bucket" } as const;
    await db.photoUpload.create({ data: { ...row, ...data } });
  }
  return `home/uploads/${file}`;
}

const keys = () => [...fake.objects.keys()].sort();
const inDeleted = () => keys().filter((key) => key.startsWith("deleted/"));
const aside = (objects: readonly string[]) => objects.map((key) => `deleted/${key}`).sort();
const isListing = (url: string) => url.includes("list-type");

/**
 * Does something once, at the first request that fits, before the bucket acts on it.
 *
 * @param fits - Which request.
 * @param act - What to do.
 */
function when(fits: (request: { method: string; url: string }) => boolean, act: () => unknown) {
  fake.before = async (request) => {
    if (!fits(request)) return null;
    fake.before = null;
    await act();
    return null;
  };
}

beforeAll(async () => {
  household = (await db.household.create({ data: { name: "Rivera", timezone: "UTC" } })).id;
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  linkId = (await db.uploadLink.create({ data: { name: "Nana", tokenHash: "hash" } })).id;
});

beforeEach(async () => {
  await db.photoUpload.deleteMany();
  await db.photo.deleteMany();
  await db.bucketMove.deleteMany();
  const data = await mkdtemp(path.join(tmpdir(), "lantern-sweep-"));
  fake = await serveFakeS3();
  // So that every listing of more than one photo has a second page.
  fake.pageSize = 3;
  vi.stubEnv("APP_DATA_DIR", data);
  for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
  mark(household);
  return async () => {
    vi.unstubAllEnvs();
    await fake.close();
    await rm(data, { recursive: true, force: true });
  };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("what the clean-up moves", () => {
  it("PHO-2: what nobody has goes to deleted/, and what a row names stays, wherever it says it is", async () => {
    const strays = [
      ...(await photo(null)),
      ...(await photo({ hidden: true })),
      ...(await photo({ hidden: true, storage: "local", deletedAt: new Date() })),
      await original(null),
      await original({ status: "declined", decidedAt: new Date() }),
      await original({ status: "approved", decidedAt: new Date() }),
    ];
    await photo();
    // As an older database says, restored after the photo moved and its file here had gone.
    const [moved = ""] = await photo({ storage: "local" });
    await photo({ storage: "immich", sourceRef: "asset" });
    await photo({ storage: "linked", sourceRef: "theirs", status: "failed" });
    await photo({ deletedAt: new Date() });
    await photo({ source: "recipe" });
    await original();
    await original({ storage: "local" });
    await original({ decidedAt: new Date() });
    const stay = keys().filter((key) => !strays.includes(key));

    vi.stubEnv("APP_PLAN", "free");
    expect(await sweepBucket(db)).toBe(strays.length);
    expect(keys()).toEqual([...stay, ...aside(strays)].sort());
    expect(fake.objects.get(`deleted/${strays[0] ?? ""}`)?.bytes).toEqual(BYTES);
    const picture = await openMedia(db, admin, moved.slice(moved.lastIndexOf("/") + 1));
    const { signal } = new AbortController();
    const answer = await picture.answer({ range: null, head: false, signal });
    expect(new Uint8Array(await new Response(answer.body).arrayBuffer())).toEqual(BYTES);
    expect(await sweepBucket(db)).toBe(0);
  });

  it("PHO-2: one let go stays a day and one nobody knows a month, by the bucket's clock rather than this server's", async () => {
    for (let count = 0; count < 3; count += 1) await photo();
    const young = [
      ...(await photo({ hidden: true }, 23)),
      ...(await photo(null, 30 * 24 - 1)),
      await original(),
    ];
    const old = [...(await photo({ hidden: true }, 25)), ...(await photo(null, 30 * 24 + 1))];
    fake.date = fromInstant(nowInstant().subtract({ hours: 12 })).toUTCString();
    expect(await sweepBucket(db)).toBe(0);
    fake.date = null;
    await expect(sweepBucket(db)).rejects.toThrow("no date");
    fake.date = undefined;
    expect(await sweepBucket(db)).toBe(4);
    expect(inDeleted()).toEqual(aside(old));
    expect(keys()).toEqual(expect.arrayContaining(young));
  });

  it("PHO-2: another install's files, and ones Lantern doesn't write, are left alone and not counted", async () => {
    await photo();
    const { id, displayKey, objects } = naming();
    const stray = objects[0] ?? "";
    const foreign = [
      `photos/${id}/${displayKey}`,
      `home2/photos/${id}/${displayKey}`,
      `deleted/home/photos/${id}/old.webp`,
      `home/${displayKey}`,
      `home/receipts/${id}.pdf`,
      "home/photos/holiday.jpg",
      `home/photos/${displayKey}`,
      `home/photos/${id}/notes.txt`,
      `home/photos/${id}/copy/${displayKey}`,
      `home/photos/${uuidv7()}/${displayKey}`,
      `home/uploads/${id}.txt`,
      `home/uploads/old/${id}.jpg`,
      `home/uploads/${"-".repeat(36)}.jpg`,
    ];
    for (const key of [...foreign, stray]) put(key, OLD_UNKNOWN);
    expect(await sweepBucket(db)).toBe(1);
    expect(keys()).toEqual(expect.arrayContaining([...foreign, `deleted/${stray}`]));
    expect(keys()).not.toContain(stray);
  });

  it("PHO-2: goes on after a file that can't be moved, which the next run takes, as one it had only copied", async () => {
    await photo();
    const strays = (await photo(null)).sort();
    fake.before = ({ method, url }) =>
      method === "DELETE" && url.endsWith(strays[0] ?? "") ? REFUSED : null;
    expect(await sweepBucket(db)).toBe(1);
    expect(keys()).toContain(strays[0]);
    expect(inDeleted()).toEqual(aside(strays));
    fake.before = null;
    expect(await sweepBucket(db)).toBe(1);
    expect(keys()).not.toContain(strays[0]);
    expect(inDeleted()).toEqual(aside(strays));
  });
});

describe("when the clean-up moves nothing", () => {
  /**
   * Checks that a run fails and leaves the bucket as it was.
   *
   * @param error - Part of what it says.
   */
  async function expectRefused(error: string): Promise<void> {
    const before = keys();
    await expect(sweepBucket(db)).rejects.toThrow(error);
    expect(keys()).toEqual(before);
  }

  it("PHO-2: more files than can be explained are unknown, as after an older backup", async () => {
    for (let count = 0; count < 6; count += 1) await photo();
    for (let count = 0; count < 5; count += 1) await photo(null);
    await original(null);
    await expectRefused("nothing of 11 of the 23 photo files");
    for (const key of keys().filter((one) => one.includes("uploads/"))) fake.objects.delete(key);
    expect(await sweepBucket(db)).toBe(10);
  });

  it("PHO-2: new unknown files count, though none would go yet, so a wrong database is told of at once", async () => {
    for (let count = 0; count < 6; count += 1) await photo();
    for (let count = 0; count < 6; count += 1) await photo(null, 1);
    await expectRefused("nothing of 12 of the 24");
  });

  it("PHO-2: this is an old server left running, and photos are uploaded to the new one a day at a time", async () => {
    fake.pageSize = 1000;
    for (let count = 0; count < 20; count += 1) await photo();
    const theirs: string[] = [];
    for (const day of [1, 2, 3, 4, 5, 6, 20, 35]) {
      theirs.push(...(await photo(null, -24 * day)));
      fake.date = fromInstant(nowInstant().add({ hours: 24 * day + 12 })).toUTCString();
      if (day <= 5) expect(await sweepBucket(db)).toBe(0);
      else await expect(sweepBucket(db)).rejects.toThrow("another server");
    }
    expect(keys()).toEqual(expect.arrayContaining(theirs));
  });

  it("PHO-2: more than half of them are unknown, however few", async () => {
    await photo(null);
    await expectRefused("nothing of 2 of the 2");
    await photo();
    await original(null);
    await expectRefused("nothing of 3 of the 5");
  });

  it("PHO-2: one in a hundred may be unknown in a large library, and hidden ones aren't, 500 a night", async () => {
    fake.pageSize = 1000;
    const rows = Array.from({ length: 900 }, (_, index) => {
      const { objects, ...row } = naming();
      for (const key of objects) put(key);
      return { ...row, source: "upload", storage: "bucket", hidden: index < 250 } as const;
    });
    await db.photo.createMany({ data: rows });
    for (let count = 0; count < 6; count += 1) await photo(null);
    expect(await sweepBucket(db)).toBe(500);
    expect(await sweepBucket(db)).toBe(12);
    for (let count = 0; count < 7; count += 1) await photo(null);
    await expectRefused("nothing of 14 of the 1314");
  });

  it("PHO-2: the mark is another household's, isn't one, can't be read, or isn't there", async () => {
    await photo();
    await photo(null);
    mark("0190f3a0-1234-7abc-8def-0123456789ab");
    await expectRefused("another household's");
    mark("<html>");
    await expectRefused("can't tell whose");
    fake.before = ({ url }) => (url.endsWith(MARKER) ? REFUSED : null);
    mark(household);
    await expectRefused("refused Lantern's key");
    fake.before = null;
    // Nothing of this household's has moved there yet, and a mark of its own would prove nothing so soon.
    fake.objects.delete(MARKER);
    const before = keys();
    expect(await sweepBucket(db)).toBe(0);
    expect(keys()).toEqual(before);
  });

  it("PHO-2: any page of the listing fails", async () => {
    await photo();
    await photo(null);
    fake.before = ({ url }) => (url.includes("continuation-token") ? REFUSED : null);
    await expectRefused("refused Lantern's key");
    fake.before = ({ url }) => (isListing(url) && url.includes("uploads") ? { status: 200 } : null);
    await expectRefused("doesn't understand");
  });

  it("PHO-2: there's no bucket", async () => {
    await photo(null);
    expect(await sweepBucket(db, {})).toBe(0);
    expect(fake.requests).toEqual([]);
  });
});

describe("what happens while it runs", () => {
  it("PHO-2, PHO-8: a photo uploaded, moved, approved, or replaced meanwhile stays", async () => {
    const jpeg = new Uint8Array(
      await sharp({ create: { width: 32, height: 24, channels: 3, background: "#3a7d6b" } })
        .jpeg()
        .toBuffer(),
    );
    await photo();
    const [stray = ""] = await photo(null);
    const waiting = await original();
    put(waiting, 48, jpeg);
    const uploadId = waiting.slice("home/uploads/".length, -".heic".length);
    const avatar = await photo({ source: "picture" }, OLD_UNKNOWN);
    const [mover, newcomer] = [naming(), naming()];
    const save = async ({ id, displayKey, thumbKey }: ReturnType<typeof naming>) => {
      const files = [displayKey, thumbKey].map((key) => ({ key, bytes: BYTES }));
      await writePhotoFiles(id, files);
      await db.photo.create({
        data: { id, displayKey, thumbKey, source: "picture", uploaded: true },
      });
    };
    await save(mover);
    // A run of the move that died had put one of its files there two days ago.
    put(mover.objects[0] ?? "");

    when(
      ({ url }) => url.includes("continuation-token"),
      async () => {
        await save(newcomer);
        const later = { clock: () => nowInstant().add({ minutes: 2 }) };
        expect(await moveUploads(db)).toBe("done");
        expect(await moveUploads(db, later)).toBe("done");
        await approveUpload(db, admin, uploadId, { send: () => Promise.resolve(null) });
        const heicThread = new URL("file:///nonexistent/heic-thread.mjs");
        expect(await runUploadApproval(db, uploadId, { heicThread })).toBe("approved");
        // The old avatar, whose row the purge drops just as its removal fails.
        await db.photo.deleteMany({ where: { displayKey: avatar[0]?.split("/").at(-1) ?? "" } });
      },
    );
    await sweepBucket(db);
    expect(keys()).toEqual(expect.arrayContaining([...mover.objects, ...newcomer.objects]));
    expect(inDeleted()).toEqual(expect.arrayContaining([`deleted/${stray}`, `deleted/${waiting}`]));
    const approved = await db.photo.findFirstOrThrow({
      where: { source: "upload", sourceRef: uploadId },
    });
    expect(approved).toMatchObject({ storage: "local", hidden: false });
    // And the approved photo's own move, and the next night, change nothing for any of them.
    await moveUploads(db);
    expect(await diskStore().stat(uploadName(`${uploadId}.heic`))).toBeNull();
    await sweepBucket(db);
    const own = (await db.photo.findMany({ where: { storage: "bucket" } })).flatMap((row) =>
      [row.displayKey, row.thumbKey].map((key) => `home/photos/${row.id}/${key}`),
    );
    expect(own).toHaveLength(8);
    expect(keys()).toEqual(expect.arrayContaining(own));
    for (const key of avatar) expect(keys()).not.toContain(key);
  });

  it("PHO-2: one a row names by the time its turn comes stays", async () => {
    await photo();
    const { objects, ...row } = naming();
    for (const key of objects) put(key, OLD_UNKNOWN);
    const sorted = [...objects].sort();
    when(
      ({ method, url }) => method === "PUT" && url.endsWith(sorted[0] ?? ""),
      () => db.photo.create({ data: { ...row, source: "upload", storage: "bucket" } }),
    );
    expect(await sweepBucket(db)).toBe(1);
    expect(keys()).toContain(sorted[1]);
  });

  it("PHO-4: one hidden while the bucket refuses to remove it goes a day later", async () => {
    await photo();
    const objects = await photo();
    const id = objects[0]?.split("/")[2] ?? "";
    fake.before = ({ method }) => (method === "GET" ? null : REFUSED);
    await updatePhoto(db, admin, id, { hidden: true });
    expect(keys()).toEqual(expect.arrayContaining(objects));
    fake.before = null;
    expect(await sweepBucket(db)).toBe(2);
    expect(inDeleted()).toEqual(aside(objects));
  });
});
