// upload.int.test.ts: GET and POST /api/v1/upload/:token, an upload link's public page: the household's name, and a
// relative's photo kept to wait for an adult, with its note.

// Public, so each guard is tried: an unknown or revoked link, a file that isn't a photo, one too large, and the hour's
// limit.

import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AttemptLimiter,
  createUploadLink,
  getDb,
  listUploadLinks,
  receiveUpload,
  revokeUploadLink,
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
