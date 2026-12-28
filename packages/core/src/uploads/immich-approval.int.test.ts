// immich-approval.int.test.ts: approving an upload while Immich is connected, against the fake Immich: the photo goes
// into the album chosen for uploads, described with the relative's note, and the next sync is brought forward.

// Without an uploads album, or when Immich refuses, the upload goes back to the queue with the reason (PHO-8).

import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { nowInstant } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { toInstant } from "../db/dates";
import { connectImmich, setImmichUploadsAlbum } from "../immich/connection";
import { fakeImmich } from "../integrations/immich/test-support";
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
 * @returns The upload's id.
 */
async function approved(note: string | null): Promise<string> {
  const { id } = await receiveUpload(db, token, new Response(new Uint8Array(jpeg)).body, note);
  await approveUpload(db, admin, id, { send: () => Promise.resolve() });
  return id;
}

/**
 * Carries the approval out, as the worker does, with the fake Immich.
 *
 * @param id - The upload.
 * @returns What became of it.
 */
const run = (id: string) =>
  runUploadApproval(db, id, {
    heicThread: NO_THREAD,
    immich: { fetch: immich.fetch, secret: SECRET },
  });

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
  jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#7a5c3a" } })
    .jpeg()
    .toBuffer();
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
