// route.int.test.ts: POST /api/v1/recipes/photos and the saves that link what it keeps: who may send a recipe's photo,
// and that a photo belongs to one recipe, even when two saves name the same upload at once.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, uploadPicture, type Principal } from "@app/core";
import { newUuidv7, recipePhotoSchema, recipeSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PRINCIPAL_HEADER, call, seedHousehold, type Seed } from "../../members/test-support";
import { PATCH } from "../[id]/route";
import { POST as CREATE } from "../route";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;
let dataDir = "";
let jpeg: Uint8Array;

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-recipe-photos-"));
  process.env.APP_DATA_DIR = dataDir;
  jpeg = new Uint8Array(
    await sharp({ create: { width: 640, height: 480, channels: 3, background: "#c87830" } })
      .jpeg()
      .toBuffer(),
  );
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

/**
 * Sends a file as the editor does: its bytes as the body.
 *
 * @param principal - Who sends it; anonymous without one.
 * @returns The response.
 */
const send = (principal?: Principal) =>
  POST(
    new Request("http://localhost/api/v1/recipes/photos", {
      method: "POST",
      headers: principal === undefined ? {} : { [PRINCIPAL_HEADER]: JSON.stringify(principal) },
      body: new Uint8Array(jpeg),
    }),
    { params: Promise.resolve({}) },
  );

/**
 * Uploads a photo as the adult and reads it back.
 *
 * @returns The photo.
 */
async function upload() {
  const response = await send(seed.adult);
  expect(response.status).toBe(201);
  return recipePhotoSchema.parse(await response.json());
}

const create = (body: Record<string, unknown>) =>
  call(CREATE, "POST", "/api/v1/recipes", { principal: seed.adult, body });
const change = (id: string, body: Record<string, unknown>) =>
  call(PATCH, "PATCH", `/api/v1/recipes/${id}`, { principal: seed.adult, body, params: { id } });
const code = async (response: Response) => ((await response.json()) as { code?: string }).code;

describe("POST /api/v1/recipes/photos", () => {
  it("MEAL-3: answers 401 without credentials, and 403 for a display, an elevated one, and a child", async () => {
    expect((await send()).status).toBe(401);
    for (const principal of [seed.display, seed.elevatedAdmin, seed.child]) {
      expect((await send(principal)).status).toBe(403);
    }
  });

  it("MEAL-3: keeps an adult's photo as a recipe photo that a new recipe's save links", async () => {
    const photo = await upload();
    const row = await getDb().photo.findUniqueOrThrow({ where: { id: photo.id } });
    expect(row.source).toBe("recipe");
    expect(photo.thumbUrl).toBe(`/api/v1/media/${row.thumbKey}`);
    const created = await create({ title: "Shakshuka", photoId: photo.id });
    expect(created.status).toBe(201);
    expect(recipeSchema.parse(await created.json()).photo).toEqual(photo);
  });

  it("MEAL-3: replaces a recipe's photo, keeps its own when named again, and refuses another recipe's", async () => {
    const first = await upload();
    const recipe = recipeSchema.parse(
      await (await create({ title: "Dal", photoId: first.id })).json(),
    );
    expect((await change(recipe.id, { photoId: first.id })).status).toBe(200);
    const other = recipeSchema.parse(await (await create({ title: "Rice" })).json());
    const taken = await change(other.id, { photoId: first.id });
    expect(taken.status).toBe(422);
    expect(await code(taken)).toBe("unknown_photo");
    const second = await upload();
    const replaced = await change(recipe.id, { photoId: second.id });
    expect(recipeSchema.parse(await replaced.json()).photo?.id).toBe(second.id);
    // The photo replaced is linked by nothing now, which the purge removes a day on.
    const left = await getDb().photo.findUniqueOrThrow({
      where: { id: first.id },
      include: { recipes: true },
    });
    expect(left.recipes).toEqual([]);
  });

  it("MEAL-3: refuses an avatar's picture and a photo that isn't there", async () => {
    const picture = await uploadPicture(
      getDb(),
      seed.adult,
      new Response(new Uint8Array(jpeg)).body,
    );
    for (const photoId of [picture.id, newUuidv7()]) {
      const response = await create({ title: "Soup", photoId });
      expect(response.status).toBe(422);
      expect(await code(response)).toBe("unknown_photo");
    }
  });

  it("MEAL-3: links one upload to one recipe when two saves name it at once", async () => {
    // Without the photo's row lock, both checks pass before either save commits, and two recipes share the photo,
    // whose files the purge then removes with whichever is deleted first.
    const photo = await upload();
    const statuses = await Promise.all([
      create({ title: "Tacos", photoId: photo.id }).then((response) => response.status),
      create({ title: "Burritos", photoId: photo.id }).then((response) => response.status),
    ]);
    expect(statuses.sort()).toEqual([201, 422]);
    expect(await getDb().recipe.count({ where: { photoId: photo.id } })).toBe(1);
  });
});
