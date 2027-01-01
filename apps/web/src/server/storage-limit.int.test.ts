// storage-limit.int.test.ts: the acceptance of the limit on uploaded photos: with it used up, the three ways to send a
// photo are refused and leave nothing behind, and everything else that keeps a file still works.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";

import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  approveUpload,
  backupDirectory,
  createUploadLink,
  getDb,
  receiveUpload,
  runBackup,
  runUploadApproval,
  setOwnAvatar,
  type Principal,
} from "@app/core";
import { recipeImportResultSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PUT as attachReceipt } from "@/app/api/v1/budget/entries/[id]/receipt/route";
import {
  PRINCIPAL_HEADER,
  call,
  seedHousehold,
  type Seed,
} from "@/app/api/v1/members/test-support";
import { POST as sendAvatar } from "@/app/api/v1/pictures/route";
import { POST as importRecipe } from "@/app/api/v1/recipes/import-url/route";
import { POST as sendRecipePhoto } from "@/app/api/v1/recipes/photos/route";
import { POST as sendUpload } from "@/app/api/v1/upload/[token]/route";
import { addTestEntry } from "../../../../packages/core/src/budget/test-support";
import type { RouteHandler } from "./route";

vi.mock("@/server/principal", () => import("@/app/api/v1/members/test-support"));

const db = getDb();
let seed: Seed;
let dataDir = "";
let jpeg: Uint8Array;
let token = "";
let waiting = "";
let server: http.Server;

/**
 * Sends the photo as a route's body, as the app and the upload page do.
 *
 * @param method - The method the route takes.
 * @param handler - The route.
 * @param params - Its path's parameters.
 * @param principal - Who sends it; nobody signed in without one.
 * @returns The response.
 */
const send = (
  method: "POST" | "PUT",
  handler: RouteHandler,
  params: Record<string, string>,
  principal?: Principal,
) =>
  handler(
    new Request("http://localhost/api/v1/", {
      method,
      headers: {
        "content-type": "application/octet-stream",
        ...(principal === undefined ? {} : { [PRINCIPAL_HEADER]: JSON.stringify(principal) }),
      },
      body: new Uint8Array(jpeg),
    }),
    { params: Promise.resolve(params) },
  );

/**
 * What's kept: every file in the data directory, and how many photo and upload rows there are.
 *
 * @returns Them.
 */
const kept = async () => ({
  files: (await readdir(dataDir, { recursive: true })).sort(),
  photos: await db.photo.count(),
  uploads: await db.photoUpload.count(),
});

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-storage-limit-"));
  process.env.APP_DATA_DIR = dataDir;
  await db.household.updateMany({
    data: { settings: { budget: true, budgetCurrency: "USD", recipeImport: true } },
  });
  jpeg = new Uint8Array(
    await sharp({ create: { width: 320, height: 240, channels: 3, background: "#3a7d6b" } })
      .jpeg()
      .toBuffer(),
  );
  const link = await createUploadLink(db, seed.adult, { name: "Grandma", expiresInDays: null });
  ({ token } = link);
  waiting = (await receiveUpload(db, token, new Response(new Uint8Array(jpeg)).body, "At the lake"))
    .id;
  // Another relative's photo takes the rest of the limit, to the byte.
  process.env.APP_STORAGE_LIMIT_MB = "1";
  await db.photoUpload.create({
    data: {
      linkId: link.link.id,
      file: "0190f3a0-0000-7000-8000-000000000601.jpg",
      mimeType: "image/jpeg",
      bytes: 1_000_000 - jpeg.length,
    },
  });
  server = http.createServer((request, response) => {
    if (request.url === "/toast.jpg") {
      response.writeHead(200, { "Content-Type": "image/jpeg" }).end(jpeg);
      return;
    }
    const recipe = {
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Plain toast",
      image: "/toast.jpg",
      recipeIngredient: ["2 slices bread"],
      recipeInstructions: "Toast the bread.",
    };
    response
      .writeHead(200, { "Content-Type": "text/html" })
      .end(`<!doctype html><script type="application/ld+json">${JSON.stringify(recipe)}</script>`);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
});

afterAll(async () => {
  delete process.env.APP_STORAGE_LIMIT_MB;
  server.closeAllConnections();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await rm(dataDir, { recursive: true, force: true });
  await db.$disconnect();
});

describe("HOST-1: with the limit on uploaded photos used up", () => {
  it("refuses an avatar, a recipe's photo, and a relative's, and leaves nothing of them", async () => {
    const before = await kept();
    for (const response of [
      await send("POST", sendAvatar, {}, seed.child),
      await send("POST", sendRecipePhoto, {}, seed.adult),
      await send("POST", sendUpload, { token }),
    ]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "storage_full" });
    }
    expect(await kept()).toEqual(before);
  });

  it("still imports a recipe with its photo", async () => {
    const { port } = server.address() as AddressInfo;
    const response = await call(importRecipe, "POST", "/api/v1/recipes/import-url", {
      principal: seed.adult,
      body: { url: `http://127.0.0.1:${String(port)}/toast` },
    });
    const result = recipeImportResultSchema.parse(await response.json());
    expect(result).toMatchObject({ status: "imported" });
    const photo = await db.photo.findFirstOrThrow({ where: { source: "recipe" } });
    expect(photo.uploaded).toBe(false);
  });

  it("still keeps a receipt and makes a backup", async () => {
    const category = await db.budgetCategory.create({ data: { kind: "expense", name: "Food" } });
    const member = seed.ids.adult;
    const { id } = await addTestEntry(
      db,
      { date: new Date("2031-03-02"), amount: 500, paidByMemberId: member },
      [{ memberId: member, categoryId: category.id, amount: 500, addedByMemberId: member }],
    );
    expect((await send("PUT", attachReceipt, { id }, seed.adult)).ok).toBe(true);
    const backup = await runBackup({
      databaseUrl: "",
      directory: backupDirectory(),
      // Stands in for pg_dump, which a developer's machine may not have.
      dump: (_, target) => writeFile(target, "dump"),
    });
    expect((await stat(path.join(backupDirectory(), backup.name))).size).toBe(4);
  });

  it("still approves a relative's photo, which an avatar can then be chosen from", async () => {
    await approveUpload(db, seed.adult, waiting, { send: () => Promise.resolve() });
    const heicThread = new URL("file:///nonexistent/heic-thread.mjs");
    expect(await runUploadApproval(db, waiting, { heicThread })).toBe("approved");
    const { photoId } = await db.photoUpload.findUniqueOrThrow({ where: { id: waiting } });
    const photo = await db.photo.findUniqueOrThrow({ where: { id: photoId ?? "" } });
    expect(photo.uploaded).toBe(true);
    const { avatarPhotoId } = await setOwnAvatar(db, seed.child, photo.id);
    const copy = await db.photo.findUniqueOrThrow({ where: { id: avatarPhotoId ?? "" } });
    expect(copy).toMatchObject({ source: "picture", uploaded: false });
  });
});
