// approval-run.int.test.ts: an approval carried out as the worker does it: the photo rendered into Lantern's From family
// album with its note as the caption, once.

// A photo that turns out unreadable when the worker renders it goes back to the queue with its reason, and so does one
// whose run fails some other way. An original may also be in the storage bucket, a fake one on 127.0.0.1 here.

import { mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createUploadLink,
  getDb,
  receiveUpload,
  runUploadApproval,
  uploadFilePath,
} from "@app/core";
import { nowInstant, waitingUploadsResponseSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bucketEnv } from "../../../../../../../packages/core/src/files/test-support";
import {
  serveFakeS3,
  type FakeS3,
} from "../../../../../../../packages/core/src/integrations/s3/test-support";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { POST as APPROVE } from "./[id]/approve/route";
import { POST as DECLINE } from "./[id]/decline/route";
import { GET as FILE } from "./[id]/file/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../members/test-support"));

/** Never opened: only a HEIC is decoded in the thread, and these photos are JPEGs. */
const NO_THREAD = new URL("file:///nonexistent/heic-thread.mjs");

let seed: Seed;
let dataDir = "";
let token = "";
let jpeg: Buffer;

/**
 * A relative's upload through the link.
 *
 * @param bytes - The photo.
 * @param note - Its note.
 * @returns The upload's id.
 */
async function upload(bytes: Uint8Array, note: string | null = null): Promise<string> {
  const { id } = await receiveUpload(
    getDb(),
    token,
    new Response(new Uint8Array(bytes)).body,
    note,
  );
  return id;
}

/**
 * The waiting uploads, as an adult sees them.
 *
 * @returns The queue.
 */
const queue = async () =>
  waitingUploadsResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/uploads", { principal: seed.adult })).json(),
  );

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-approvals-"));
  process.env.APP_DATA_DIR = dataDir;
  jpeg = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#3a7d6b" } })
    .jpeg()
    .toBuffer();
  ({ token } = await createUploadLink(getDb(), seed.adult, {
    name: "Grandma",
    expiresInDays: null,
  }));
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

describe("carrying out an approval", () => {
  it("PHO-8: an approval is carried out into Lantern's From family album, the note as its caption", async () => {
    const id = await upload(new Uint8Array(jpeg), "Ana at the beach");
    const row = await getDb().photoUpload.findUniqueOrThrow({ where: { id } });
    const approved = await call(APPROVE, "POST", `/api/v1/uploads/${id}/approve`, {
      principal: seed.adult,
      params: { id },
    });
    expect(approved.status).toBe(202);
    expect((await queue())[0]).toMatchObject({ id, approving: true });

    expect(await runUploadApproval(getDb(), id, { heicThread: NO_THREAD })).toBe("approved");
    const done = await getDb().photoUpload.findUniqueOrThrow({ where: { id } });
    expect(done.status).toBe("approved");
    const photo = await getDb().photo.findUniqueOrThrow({
      where: { id: done.photoId ?? "" },
      include: { albums: { include: { album: true } } },
    });
    expect(photo).toMatchObject({ source: "upload", status: "ready", caption: "Ana at the beach" });
    expect(photo.albums.map(({ album }) => [album.name, album.isUploads])).toEqual([
      ["From family", true],
    ]);
    // The uploaded file goes once the photo is Lantern's own.
    await expect(stat(uploadFilePath(row.file))).rejects.toThrow();
    expect(await queue()).toEqual([]);
    // Carried out once: a second run finds nothing to do.
    expect(await runUploadApproval(getDb(), id, { heicThread: NO_THREAD })).toBe("skipped");
  });

  it("PHO-8: a photo its link approved is carried out the same way, with no one deciding", async () => {
    const link = await createUploadLink(getDb(), seed.adult, {
      name: "Nana",
      expiresInDays: null,
      autoApprove: true,
    });
    const { id } = await receiveUpload(
      getDb(),
      link.token,
      new Response(new Uint8Array(jpeg)).body,
      "At the lake",
    );
    expect(await runUploadApproval(getDb(), id, { heicThread: NO_THREAD })).toBe("approved");
    const done = await getDb().photoUpload.findUniqueOrThrow({ where: { id } });
    const photo = await getDb().photo.findUniqueOrThrow({ where: { id: done.photoId ?? "" } });
    expect(photo).toMatchObject({ source: "upload", status: "ready", caption: "At the lake" });
    expect(await queue()).toEqual([]);
  });

  // A file can start like a JPEG and still not be one; the worker finds out, and the adult sees why.
  it("PHO-8: a photo the worker can't read goes back to the queue with its reason", async () => {
    const broken = new Uint8Array(4096);
    broken.set(jpeg.subarray(0, 64));
    const id = await upload(broken);
    await call(APPROVE, "POST", `/api/v1/uploads/${id}/approve`, {
      principal: seed.adult,
      params: { id },
    });
    expect(await runUploadApproval(getDb(), id, { heicThread: NO_THREAD })).toBe("corrupt");
    expect((await queue()).find((one) => one.id === id)).toMatchObject({
      approving: false,
      errorCode: "corrupt",
    });
  });

  // Only an unreadable photo or Immich's refusal put an upload back; any other failure (a full disk, the database) left
  // it approving for good, never carried out and never declinable (#1370). A file where photos/ goes stands in for it.
  it("PHO-8: a run that fails unexpectedly goes back to the queue, as internal", async () => {
    const id = await upload(jpeg);
    await call(APPROVE, "POST", `/api/v1/uploads/${id}/approve`, {
      principal: seed.adult,
      params: { id },
    });
    const photos = path.join(dataDir, "photos");
    await rename(photos, `${photos}-aside`);
    await writeFile(photos, "not a directory");
    try {
      await expect(runUploadApproval(getDb(), id, { heicThread: NO_THREAD })).rejects.toThrow();
    } finally {
      await rm(photos);
      await rename(`${photos}-aside`, photos);
    }
    expect((await queue()).find((one) => one.id === id)).toMatchObject({
      approving: false,
      errorCode: "internal",
    });
  });
});

describe("an upload whose original is in the storage bucket", () => {
  let fake: FakeS3;

  beforeEach(async () => {
    fake = await serveFakeS3();
    for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
    return () => {
      vi.unstubAllEnvs();
      return fake.close();
    };
  });

  /**
   * A relative's upload, its original moved to the bucket.
   *
   * @returns Its id, and its object's key.
   */
  async function uploadInBucket(): Promise<{ id: string; key: string }> {
    const id = await upload(new Uint8Array(jpeg));
    const { file } = await getDb().photoUpload.update({
      where: { id },
      data: { storage: "bucket" },
    });
    await rm(uploadFilePath(file));
    const key = `home/uploads/${file}`;
    const object = { bytes: new Uint8Array(jpeg), contentType: "image/jpeg" };
    fake.objects.set(key, { ...object, lastModified: nowInstant() });
    return { id, key };
  }

  /**
   * Calls one of an upload's routes as the adult.
   *
   * @param handler - The route.
   * @param id - The upload.
   * @param method - The method.
   * @returns The answer.
   */
  const act = (handler: typeof FILE, id: string, method: "GET" | "POST") =>
    call(handler, method, `/api/v1/uploads/${id}`, { principal: seed.adult, params: { id } });

  it("PHO-8: shows it to the adult deciding, and keeps it aside once it's approved or declined", async () => {
    const approved = await uploadInBucket();
    const preview = await act(FILE, approved.id, "GET");
    expect(preview.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await preview.arrayBuffer()).equals(jpeg)).toBe(true);
    await getDb().photoUpload.update({
      where: { id: approved.id },
      data: { decidedAt: new Date() },
    });
    const deps = { heicThread: NO_THREAD };
    expect(await runUploadApproval(getDb(), approved.id, deps)).toBe("approved");

    const declined = await uploadInBucket();
    expect((await act(DECLINE, declined.id, "POST")).status).toBe(204);
    expect([...fake.objects.keys()].sort()).toEqual(
      [approved, declined].map(({ key }) => `deleted/${key}`).sort(),
    );
  });

  // "The photo's file is gone. Decline it" would have an adult throw away a photo that's safe in the bucket.
  it("PHO-8: goes back to the queue during an outage, and never calls the photo gone", async () => {
    const { id, key } = await uploadInBucket();
    const refusal = { status: 403, code: "AccessDenied" };
    fake.failures.push(refusal);
    const preview = await act(FILE, id, "GET");
    expect(preview.status).toBe(502);
    expect(await preview.text()).not.toContain("APP_S3");
    await getDb().photoUpload.update({ where: { id }, data: { decidedAt: new Date() } });
    fake.failures.push(refusal);
    await expect(runUploadApproval(getDb(), id, { heicThread: NO_THREAD })).rejects.toThrow();
    expect((await queue()).find((one) => one.id === id)).toMatchObject({
      approving: false,
      errorCode: "internal",
    });
    expect([...fake.objects.keys()]).toEqual([key]);
  });
});
