// upload.int.test.ts: GET and POST /api/v1/upload/:token, an upload link's public page: the household's name, and a
// relative's photo kept to wait for an adult, with its note.

// Public, so each guard is tried: an unknown or revoked link, a file that isn't a photo, one too large, and the hour's
// limit. A link that approves its photos queues each as it arrives, and falls back to waiting when it can't.

import { createHash } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  APPROVE_UPLOAD_QUEUE,
  AttemptLimiter,
  createUploadLink,
  getDb,
  listUploadLinks,
  receiveUpload,
  revokeUploadLink,
  updateUploadLink,
  uploadFilePath,
} from "@app/core";
import { UPLOAD_NOTE_HEADER, uploadPageSchema, uploadReceivedSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;
let dataDir = "";
let jpeg: Buffer;
let token = "";

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-uploads-"));
  process.env.APP_DATA_DIR = dataDir;
  jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c87830" } })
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

/**
 * Sends a photo through the route, as the upload page does.
 *
 * @param body - The file's bytes.
 * @param note - The note, sent URI-encoded, or none.
 * @param link - The link's token; the live one by default.
 * @returns The response.
 */
const send = (body: Uint8Array, note?: string, link = token) =>
  POST(
    new Request(`http://localhost/api/v1/upload/${link}`, {
      method: "POST",
      headers:
        note === undefined
          ? { "content-type": "application/octet-stream" }
          : {
              "content-type": "application/octet-stream",
              [UPLOAD_NOTE_HEADER]: encodeURIComponent(note),
            },
      body: new Uint8Array(body),
    }),
    { params: Promise.resolve({ token: link }) },
  );

/**
 * A photo as a request's body.
 *
 * @returns The stream.
 */
const photo = () => new Response(new Uint8Array(jpeg)).body;

/**
 * An upload's row.
 *
 * @param id - The upload.
 * @returns It.
 */
const rowOf = (id: string) => getDb().photoUpload.findUniqueOrThrow({ where: { id } });

describe("an upload link's page", () => {
  it("PHO-8: shows the household's name for a live link, and nothing for another", async () => {
    const page = await call(GET, "GET", `/api/v1/upload/${token}`, { params: { token } });
    expect(page.status).toBe(200);
    expect(uploadPageSchema.parse(await page.json()).household).not.toBe("");
    const unknown = await call(GET, "GET", "/api/v1/upload/nope", { params: { token: "nope" } });
    expect(unknown.status).toBe(404);
  });

  it("PHO-8: keeps a photo with its note to wait for an adult, judged by its bytes", async () => {
    const response = await send(new Uint8Array(jpeg), "Ana's birthday 🎂");
    expect(response.status).toBe(201);
    const { id } = uploadReceivedSchema.parse(await response.json());
    const row = await getDb().photoUpload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      status: "waiting",
      note: "Ana's birthday 🎂",
      mimeType: "image/jpeg",
      bytes: jpeg.length,
    });
    expect((await stat(uploadFilePath(row.file))).size).toBe(jpeg.length);
    const [link] = await listUploadLinks(getDb(), seed.adult);
    expect(link).toMatchObject({ name: "Grandma", waiting: 1 });
    expect(link?.lastUsedAt).not.toBeNull();
  });

  it("PHO-8: refuses a file that isn't a photo, and one past 25 MB", async () => {
    const text = await send(new TextEncoder().encode("not a photo at all"));
    expect(text.status).toBe(422);
    expect(await text.json()).toMatchObject({ code: "unsupported_file" });
    const huge = new Uint8Array(25 * 1024 * 1024 + 1);
    huge.set(jpeg.subarray(0, 16));
    const large = await send(huge);
    expect(large.status).toBe(422);
    expect(await large.json()).toMatchObject({ code: "file_too_large" });
  });

  // The page leaves videos out itself, but a link's address can be sent anything, so the server refuses them too.
  it.each([
    ["an MP4", "ftypisom\0\0\u0002\0isomiso2avc1mp41"],
    ["an iPhone's MOV", "ftypqt  \0\0\0\0qt  "],
    ["a WebM", "\u001aE\u00df\u00a3 webm"],
  ])("PHO-8: refuses %s, and keeps nothing of it", async (_, start) => {
    const before = await getDb().photoUpload.count();
    const video = new Uint8Array(4096);
    video.set([0, 0, 0, 32], 0);
    video.set(Buffer.from(start, "latin1"), start.startsWith("ftyp") ? 4 : 0);
    const response = await send(video);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "unsupported_file" });
    expect(await getDb().photoUpload.count()).toBe(before);
  });

  it("PHO-8: stops at the hour's photos for a link", async () => {
    const limiter = new AttemptLimiter(1, 3600);
    const body = () => new Response(new Uint8Array(jpeg)).body;
    await receiveUpload(getDb(), token, body(), null, { limiter });
    await expect(receiveUpload(getDb(), token, body(), null, { limiter })).rejects.toMatchObject({
      code: "too_many_uploads",
    });
  });

  it("PHO-8: a revoked link takes nothing more", async () => {
    const [link] = await listUploadLinks(getDb(), seed.adult);
    await revokeUploadLink(getDb(), seed.adult, link?.id ?? "");
    expect((await send(new Uint8Array(jpeg))).status).toBe(404);
    const page = await call(GET, "GET", `/api/v1/upload/${token}`, { params: { token } });
    expect(page.status).toBe(404);
  });
});

describe("a link that approves its photos", () => {
  // Inserted without the new column, as every link made before it was: its address still opens, its photos still wait, and
  // the switch works on it.
  it("PHO-8: a link made before the switch keeps working, and can be switched on", async () => {
    const old = "a-link-made-before-automatic-approval-came";
    const hash = createHash("sha256").update(old).digest("hex");
    const [row] = await getDb().$queryRaw<{ id: string }[]>`
      INSERT INTO upload_link (id, name, token_hash)
      VALUES (gen_random_uuid(), 'Great-aunt Rosa', ${hash}) RETURNING id`;
    const id = row?.id ?? "";
    const page = async () =>
      uploadPageSchema.parse(
        await (await call(GET, "GET", `/api/v1/upload/${old}`, { params: { token: old } })).json(),
      );
    expect((await page()).autoApprove).toBe(false);
    const first = await send(new Uint8Array(jpeg), undefined, old);
    expect(first.status).toBe(201);
    const { id: waiting } = uploadReceivedSchema.parse(await first.json());
    expect((await rowOf(waiting)).decidedAt).toBeNull();

    await updateUploadLink(getDb(), seed.adult, id, { autoApprove: true });
    expect((await page()).autoApprove).toBe(true);
    const second = await send(new Uint8Array(jpeg), undefined, old);
    expect(second.status).toBe(201);
    const { id: approved } = uploadReceivedSchema.parse(await second.json());
    expect((await rowOf(approved)).decidedAt).not.toBeNull();
    // The one already waiting was sent to be looked at first, so it still is.
    expect(await rowOf(waiting)).toMatchObject({ status: "waiting", decidedAt: null });
  });

  it("PHO-8: queues each photo for the worker once, approved by no one in particular", async () => {
    const made = await createUploadLink(getDb(), seed.adult, {
      name: "Nana",
      expiresInDays: null,
      autoApprove: true,
    });
    const sent = vi.fn(() => Promise.resolve());
    const { id } = await receiveUpload(getDb(), made.token, photo(), "At the lake", { send: sent });
    expect(sent.mock.calls).toEqual([[APPROVE_UPLOAD_QUEUE, { uploadId: id }]]);
    const row = await rowOf(id);
    expect(row).toMatchObject({ status: "waiting", decidedById: null, errorCode: null });
    expect(row.decidedAt).not.toBeNull();
    expect(
      await getDb().auditLog.findFirstOrThrow({
        where: { action: "upload.approve", entityId: id },
      }),
    ).toMatchObject({ actor: "system", memberId: null, diff: { linkId: made.link.id } });
  });

  // The relative's photo did arrive, so they aren't told it failed; an adult finds it waiting, with a reason.
  it("PHO-8: a photo whose approval can't be queued waits for an adult", async () => {
    const made = await createUploadLink(getDb(), seed.adult, {
      name: "Nonno",
      expiresInDays: null,
      autoApprove: true,
    });
    const { id } = await receiveUpload(getDb(), made.token, photo(), null, {
      send: () => Promise.reject(new Error("queue down")),
    });
    expect(await rowOf(id)).toMatchObject({
      status: "waiting",
      decidedAt: null,
      errorCode: "internal",
    });
  });

  // A photo takes a while to arrive on a slow phone, and the adult's latest word is the one that counts.
  it.each([
    [
      "switched off",
      (id: string) => updateUploadLink(getDb(), seed.adult, id, { autoApprove: false }),
    ],
    ["revoked", (id: string) => revokeUploadLink(getDb(), seed.adult, id)],
  ])("PHO-8: a photo arriving as its link is %s waits for an adult", async (_, change) => {
    const made = await createUploadLink(getDb(), seed.adult, {
      name: "Cousin Leo",
      expiresInDays: null,
      autoApprove: true,
    });
    const sent = vi.fn(() => Promise.resolve());
    const slow = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          await change(made.link.id);
          controller.enqueue(new Uint8Array(jpeg));
          controller.close();
        },
      },
      // Nothing is read ahead, so the change lands once the upload has begun.
      { highWaterMark: 0 },
    );
    const { id } = await receiveUpload(getDb(), made.token, slow, null, { send: sent });
    expect(sent).not.toHaveBeenCalled();
    expect(await rowOf(id)).toMatchObject({ status: "waiting", decidedAt: null });
  });
});
