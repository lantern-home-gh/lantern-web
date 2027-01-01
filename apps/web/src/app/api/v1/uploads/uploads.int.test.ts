// uploads.int.test.ts: the approval queue: GET /api/v1/uploads, a waiting photo's file, approving (queued for the
// worker), and declining.

// Adults and admins only; an upload being approved can't be declined meanwhile.

import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createUploadLink, getDb, receiveUpload, uploadFilePath } from "@app/core";
import { waitingUploadsResponseSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { POST as APPROVE } from "./[id]/approve/route";
import { POST as DECLINE } from "./[id]/decline/route";
import { GET as FILE } from "./[id]/file/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../members/test-support"));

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

describe("approving uploads", () => {
  it("PHO-8: lists the waiting uploads with their link, for adults and admins only", async () => {
    const id = await upload(new Uint8Array(jpeg), "Ana at the beach");
    const [first] = await queue();
    expect(first).toMatchObject({
      id,
      linkName: "Grandma",
      note: "Ana at the beach",
      mimeType: "image/jpeg",
      approving: false,
      errorCode: null,
    });
    expect((await call(GET, "GET", "/api/v1/uploads", { principal: seed.child })).status).toBe(403);
    const file = await call(FILE, "GET", `/api/v1/uploads/${id}/file`, {
      principal: seed.adult,
      params: { id },
    });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/jpeg");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await file.arrayBuffer()).equals(jpeg)).toBe(true);
  });

  it("PHO-8: approving notes the decision and queues it for the worker, repeatably", async () => {
    const [waiting] = await queue();
    const id = waiting?.id ?? "";
    const approve = () =>
      call(APPROVE, "POST", `/api/v1/uploads/${id}/approve`, {
        principal: seed.adult,
        params: { id },
      });
    expect((await approve()).status).toBe(202);
    expect((await queue())[0]).toMatchObject({ id, approving: true });
    expect((await approve()).status).toBe(202);
    expect(
      await getDb().auditLog.count({ where: { action: "upload.approve", entityId: id } }),
    ).toBe(1);
    // Being approved, it can't be declined meanwhile.
    const decline = await call(DECLINE, "POST", `/api/v1/uploads/${id}/decline`, {
      principal: seed.adult,
      params: { id },
    });
    expect(decline.status).toBe(404);
  });

  it("PHO-8: declining deletes the upload's file, and it can't be decided again", async () => {
    const id = await upload(new Uint8Array(jpeg));
    const row = await getDb().photoUpload.findUniqueOrThrow({ where: { id } });
    const decline = () =>
      call(DECLINE, "POST", `/api/v1/uploads/${id}/decline`, {
        principal: seed.adult,
        params: { id },
      });
    expect((await decline()).status).toBe(204);
    expect((await getDb().photoUpload.findUniqueOrThrow({ where: { id } })).status).toBe(
      "declined",
    );
    await expect(stat(uploadFilePath(row.file))).rejects.toThrow();
    expect((await decline()).status).toBe(404);
  });

  // It was declined by then, so a failure sent the adult back to an upload that had left the queue.
  it("PHO-8: declining succeeds when the file can't be removed", async () => {
    const id = await upload(new Uint8Array(jpeg));
    const broken = await mkdtemp(path.join(tmpdir(), "lantern-broken-"));
    await writeFile(path.join(broken, "uploads"), "");
    process.env.APP_DATA_DIR = broken;
    const declined = await call(DECLINE, "POST", `/api/v1/uploads/${id}/decline`, {
      principal: seed.adult,
      params: { id },
    });
    process.env.APP_DATA_DIR = dataDir;
    expect(declined.status).toBe(204);
    expect((await queue()).map((one) => one.id)).not.toContain(id);
  });
});
