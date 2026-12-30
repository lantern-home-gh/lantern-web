// approval-run.int.test.ts: an approval carried out as the worker does it: the photo rendered into Lantern's From family
// album with its note as the caption, once.

// A photo that turns out unreadable when the worker renders it goes back to the queue with its reason, and so does one
// whose run fails some other way.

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
import { waitingUploadsResponseSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { POST as APPROVE } from "./[id]/approve/route";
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
