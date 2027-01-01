// immich-approval.int.test.ts: approving an upload while Immich is connected, against the fake Immich: the photo goes
// into the album chosen for uploads, described with the relative's note, and the next sync is brought forward.

// Without an uploads album, when Immich refuses, or while Immich hasn't said it holds the photo outside its trash, the
// upload goes back to the queue with the reason and keeps its file (PHO-8).

import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { nowInstant } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { toInstant } from "../db/dates";
import { connectImmich, setImmichUploadsAlbum } from "../immich/connection";
import { fakeChecksum, fakeImmich } from "../integrations/immich/test-support";
import type { Principal } from "../principal";
import { approveUpload, runUploadApproval } from "./decide";
import { uploadFilePath } from "./files";
import { createUploadLink } from "./links";
import { receiveUpload } from "./receive";

const db = getDb();
const KEY = "immich-key";
const SECRET = "0123456789abcdef0123456789abcdef";
const FAMILY = "0190f3a0-0000-7000-8000-00000000fa01";
/** Never opened: only a HEIC is decoded in the thread, and nothing is rendered on the Immich path. */
const NO_THREAD = new URL("file:///nonexistent/heic-thread.mjs");

const immich = fakeImmich({ apiKey: KEY, albums: [{ id: FAMILY, name: "Family" }] });
let admin: Principal;
let familyAlbum = "";
let dataDir = "";
let token = "";
let jpeg: Buffer;

/**
 * A relative's upload, approved and waiting for the worker.
 *
 * @param note - Its note.
 * @param bytes - The photo; the same one each time by default.
 * @returns The upload's id.
 */
async function approved(note: string | null, bytes: Uint8Array = jpeg): Promise<string> {
  const { id } = await receiveUpload(db, token, new Response(new Uint8Array(bytes)).body, note);
  await approveUpload(db, admin, id, { send: () => Promise.resolve() });
  return id;
}

/**
 * Carries the approval out, as the worker does, with the fake Immich.
 *
 * @param id - The upload.
 * @param fetchImmich - The fetch that reaches Immich; the fake's by default.
 * @returns What became of it.
 */
const run = (id: string, fetchImmich: typeof fetch = immich.fetch) =>
  runUploadApproval(db, id, {
    heicThread: NO_THREAD,
    immich: { fetch: fetchImmich, secret: SECRET },
  });

/**
 * A photo of one colour, so Immich has no other with its checksum.
 *
 * @param background - The colour.
 * @returns The JPEG.
 */
const photo = (background: string) =>
  sharp({ create: { width: 64, height: 48, channels: 3, background } })
    .jpeg()
    .toBuffer();

/**
 * The fake's fetch, but for reading an asset back, `GET /assets/{id}`.
 *
 * @param answer - Answers that call, given how the fake would.
 * @returns The fetch.
 */
function readingBack(answer: (asFake: () => Promise<Response>) => Promise<Response>): typeof fetch {
  return (input, init) => {
    const request = new Request(input, init);
    return request.method === "GET" && /\/assets\/[^/]+$/.test(request.url)
      ? answer(() => immich.fetch(request))
      : immich.fetch(request);
  };
}

/**
 * Checks an upload is back in the queue with a reason, its original still here.
 *
 * @param id - The upload.
 * @param errorCode - The reason.
 */
async function expectKept(id: string, errorCode: string): Promise<void> {
  const upload = await db.photoUpload.findUniqueOrThrow({ where: { id } });
  expect(upload).toMatchObject({ status: "waiting", decidedAt: null, errorCode });
  expect((await stat(uploadFilePath(upload.file))).size).toBe(upload.bytes);
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-immich-uploads-"));
  process.env.APP_DATA_DIR = dataDir;
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const member = await db.member.create({ data: { name: "Alex", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-admin", memberId: member.id, role: "admin" };
  await connectImmich(
    db,
    admin,
    { address: "http://immich.local:2283", apiKey: KEY },
    { fetch: immich.fetch, secret: SECRET },
  );
  familyAlbum = (await db.album.create({ data: { name: "Family", immichAlbumId: FAMILY } })).id;
  jpeg = await photo("#7a5c3a");
  ({ token } = await createUploadLink(db, admin, { name: "Grandma", expiresInDays: null }));
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await db.$disconnect();
});

describe("approving an upload into Immich", () => {
  it("PHO-8: waits, with its reason, until an admin chooses where uploads go", async () => {
    const id = await approved(null);
    expect(await run(id)).toBe("no_uploads_album");
    expect(await db.photoUpload.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "waiting",
      decidedAt: null,
      errorCode: "no_uploads_album",
    });
    const local = await db.album.create({ data: { name: "Not from Immich" } });
    await expect(setImmichUploadsAlbum(db, admin, local.id)).rejects.toMatchObject({
      code: "not_chosen",
    });
    expect((await setImmichUploadsAlbum(db, admin, familyAlbum)).uploadsAlbumId).toBe(familyAlbum);
  });

  it("PHO-8: uploads the photo as sent into the uploads album, described, and brings the sync forward", async () => {
    await db.immichServer.update({
      where: { singleton: true },
      data: { nextSyncAt: new Date("2099-01-01T00:00:00Z") },
    });
    const id = await approved("Ana's first steps");
    const { file } = await db.photoUpload.findUniqueOrThrow({ where: { id } });
    expect(await run(id)).toBe("approved");
    const done = await db.photoUpload.findUniqueOrThrow({ where: { id } });
    expect(done).toMatchObject({ status: "approved", errorCode: null, photoId: null });
    const asset = immich.state.assets.find((one) => one.id === done.immichAssetId);
    expect(asset).toMatchObject({ albumIds: [FAMILY], description: "Ana's first steps" });
    const upload = immich.state.requests.find(
      (request) => request.method === "POST" && request.path === "/assets",
    );
    expect(upload?.body).toMatchObject({
      deviceAssetId: id,
      deviceId: "lantern",
      assetData: { name: file, size: jpeg.length },
    });
    const server = await db.immichServer.findUniqueOrThrow({ where: { singleton: true } });
    expect(toInstant(server.nextSyncAt).epochMilliseconds).toBeLessThanOrEqual(
      nowInstant().epochMilliseconds,
    );
    // Immich has it now; Lantern keeps no copy of the file, and the sync brings the photo in.
    await expect(stat(uploadFilePath(file))).rejects.toThrow();
  });

  it("PHO-8: goes back to the queue when Immich refuses the upload", async () => {
    const id = await approved(null);
    immich.state.fail = { path: "/assets", status: 403 };
    try {
      expect(await run(id)).toBe("immich_unauthorized");
    } finally {
      immich.state.fail = null;
    }
    expect(await db.photoUpload.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "waiting",
      decidedAt: null,
      errorCode: "immich_unauthorized",
    });
  });

  // Immich takes a file whose twin is in its trash as a duplicate, then empties the trash: deleted here on the word
  // "duplicate" alone, the photo was lost everywhere (#2157).
  it("PHO-8: keeps the original while Immich's copy is in its trash, and goes through once it's restored", async () => {
    const bytes = await photo("#204060");
    const twin = { id: "twin", albumIds: [], checksum: fakeChecksum(bytes) };
    immich.state.assets.push({ ...twin, isTrashed: true });
    const id = await approved("The lake", bytes);
    expect(await run(id)).toBe("immich_trashed");
    await expectKept(id, "immich_trashed");
    // Nothing is written to a photo someone deleted.
    expect(immich.state.assets.find((asset) => asset.id === "twin")).toEqual({
      ...twin,
      isTrashed: true,
    });

    immich.state.assets = immich.state.assets.map((asset) => (asset.id === "twin" ? twin : asset));
    await approveUpload(db, admin, id, { send: () => Promise.resolve() });
    expect(await run(id)).toBe("approved");
    const done = await db.photoUpload.findUniqueOrThrow({ where: { id } });
    expect(done).toMatchObject({ status: "approved", immichAssetId: "twin", errorCode: null });
    await expect(stat(uploadFilePath(done.file))).rejects.toThrow();
  });

  it("PHO-8: keeps the original whenever Immich doesn't say it has the photo", async () => {
    const id = await approved(null, await photo("#406020"));
    const answers: [string, () => Promise<Response>][] = [
      // An asset gone, or in the locked folder.
      [
        "immich_not_found",
        () =>
          Promise.resolve(
            Response.json({ message: "Not found or no asset.read access" }, { status: 400 }),
          ),
      ],
      ["immich_not_found", () => Promise.resolve(new Response(null, { status: 404 }))],
      ["immich_unauthorized", () => Promise.resolve(new Response(null, { status: 403 }))],
      ["immich_unreachable", () => Promise.resolve(new Response(null, { status: 502 }))],
      ["immich_unreachable", () => Promise.reject(new TypeError("fetch failed"))],
      ["immich_bad_response", () => Promise.resolve(new Response("<html>Sign in</html>"))],
      ["immich_bad_response", () => Promise.resolve(Response.json({ isTrashed: false }))],
    ];
    for (const [code, answer] of answers) {
      await approveUpload(db, admin, id, { send: () => Promise.resolve() });
      expect(await run(id, readingBack(answer))).toBe(code);
      await expectKept(id, code);
    }
  });

  // Removing the file came after the approval was saved, and its failure marked the approved upload as failed.
  it("PHO-8: stays approved when its file can't be removed afterwards", async () => {
    const id = await approved(null, await photo("#602040"));
    const file = uploadFilePath((await db.photoUpload.findUniqueOrThrow({ where: { id } })).file);
    // A folder in the file's place, put there once the file has been sent, can't be removed as a file.
    const blocked = readingBack(async (asFake) => {
      await rm(file);
      await mkdir(file);
      return asFake();
    });
    expect(await run(id, blocked)).toBe("approved");
    const done = await db.photoUpload.findUniqueOrThrow({ where: { id } });
    expect(done).toMatchObject({ status: "approved", errorCode: null });
    expect(done.decidedAt).not.toBeNull();
    expect((await stat(file)).isDirectory()).toBe(true);
  });

  it("PHO-8: never takes back an approval already carried out", async () => {
    const { id } = await receiveUpload(
      db,
      token,
      new Response(new Uint8Array(await photo("#806040"))).body,
      null,
    );
    // The queue took the job, and the worker finished it, before the queue's own answer failed.
    const send = async () => {
      await run(id);
      throw new Error("connection lost");
    };
    await expect(approveUpload(db, admin, id, { send })).rejects.toThrow("connection lost");
    const done = await db.photoUpload.findUniqueOrThrow({ where: { id } });
    expect(done.status).toBe("approved");
    expect(done.decidedAt).not.toBeNull();
  });

  // With the decision kept and no job to carry it out, the upload stayed approving for good (#1370).
  it("PHO-8: takes the decision back when its job can't be queued", async () => {
    const { id } = await receiveUpload(db, token, new Response(new Uint8Array(jpeg)).body, null);
    await expect(
      approveUpload(db, admin, id, { send: () => Promise.reject(new Error("queue down")) }),
    ).rejects.toThrow("queue down");
    expect(await db.photoUpload.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "waiting",
      decidedAt: null,
    });
  });
});
