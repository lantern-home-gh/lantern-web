// route.int.test.ts: POST /api/v1/pictures: a signed-in member uploads an avatar as the request's body; a display
// can't, and a file that isn't a picture, a HEIC, or one past 15 MB is refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, type Principal } from "@app/core";
import { uploadedPictureSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PRINCIPAL_HEADER, seedHousehold, type Seed } from "../members/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;
let dataDir = "";

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-pictures-"));
  process.env.APP_DATA_DIR = dataDir;
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

/**
 * Sends a file through the route, as the app does: its bytes as the body, with whatever type the browser gave it.
 *
 * @param body - The file's bytes.
 * @param principal - Who sends it; anonymous without one.
 * @returns The response.
 */
const send = (body: Uint8Array, principal?: Principal) =>
  POST(
    new Request("http://localhost/api/v1/pictures", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        ...(principal === undefined ? {} : { [PRINCIPAL_HEADER]: JSON.stringify(principal) }),
      },
      body: new Uint8Array(body),
    }),
    { params: Promise.resolve({}) },
  );

/** The start of a HEIC file: a box of type `ftyp` with the brand `heic`. */
const HEIC_START = Uint8Array.from([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31,
  0x68, 0x65, 0x69, 0x63,
]);

describe("POST /api/v1/pictures", () => {
  it("PHO-1: answers 401 without credentials and 403 for a display", async () => {
    const png = new Uint8Array(
      await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } })
        .png()
        .toBuffer(),
    );
    expect((await send(png)).status).toBe(401);
    expect((await send(png, seed.display)).status).toBe(403);
  });

  it("PHO-1: keeps a contributor's photo as a picture and answers its id and thumbnail", async () => {
    const jpeg = await sharp({
      create: { width: 640, height: 480, channels: 3, background: "#c87830" },
    })
      .jpeg()
      .toBuffer();
    const response = await send(new Uint8Array(jpeg), seed.contributor);
    expect(response.status).toBe(201);
    const picture = uploadedPictureSchema.parse(await response.json());
    const row = await getDb().photo.findUniqueOrThrow({ where: { id: picture.id } });
    expect(row.source).toBe("picture");
    expect(picture.url).toBe(`/api/v1/media/${row.thumbKey}`);
  });

  it("PHO-1: refuses text and a HEIC as unsupported, and a file past 15 MB as too large", async () => {
    const problem = async (response: Response) => ({
      status: response.status,
      code: ((await response.json()) as { code?: string }).code,
    });
    expect(await problem(await send(new TextEncoder().encode("<svg/>"), seed.adult))).toEqual({
      status: 422,
      code: "unsupported_file",
    });
    expect(await problem(await send(HEIC_START, seed.adult))).toEqual({
      status: 422,
      code: "unsupported_file",
    });
    expect(await problem(await send(new Uint8Array(15 * 1024 * 1024 + 1), seed.adult))).toEqual({
      status: 422,
      code: "file_too_large",
    });
  });
});
