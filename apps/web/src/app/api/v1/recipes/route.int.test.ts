// route.int.test.ts: /api/v1/recipes: 401 without credentials; every role and a display read the box; an admin, an
// adult, and an elevated display add recipes, while a child, a display without a PIN, and the contributor can't.

// Ingredient lines are parsed by the server and name their products, which a merge moves and a delete drops; links lose
// their tracking; ids can't be reused; favourites and links change; a linked photo is served by the media route and
// unlinked with `photoId: null`; deleting is soft and for those who may delete records; and every write is announced
// and audited.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { deleteProduct, getDb, mergeProducts, storeRecipePhoto, type Principal } from "@app/core";
import sharp from "sharp";
import { recipeSchema, recipesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as MEDIA } from "../media/[key]/route";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, GET as GET_ONE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let elevated: Principal;

beforeAll(async () => {
  seed = await seedCalendar();
  elevated = {
    kind: "device-elevated",
    deviceId: "display-1",
    memberId: seed.ids.adult,
    role: "adult",
  };
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const post = (body: unknown, principal: Principal = seed.adult) =>
  call(POST, "POST", "/api/v1/recipes", { principal, body });
const one = (method: string, id: string, options: { principal?: Principal; body?: unknown } = {}) =>
  call(
    method === "GET" ? GET_ONE : method === "PATCH" ? PATCH : DELETE,
    method,
    `/api/v1/recipes/${id}`,
    {
      principal: seed.adult,
      ...options,
      params: { id },
    },
  );

describe("/api/v1/recipes", () => {
  it("answers 401 without credentials, and lets every role but the contributor, and a display, read the box", async () => {
    expect((await call(GET, "GET", "/api/v1/recipes")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/recipes", { principal })).status).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/recipes", { principal: seed.contributor })).status,
    ).toBe(403);
  });

  it("MEAL-3: adds a recipe for an admin, an adult, and an elevated display, parsing its lines", async () => {
    for (const principal of [seed.admin, seed.adult, elevated]) {
      const response = await post(
        {
          title: "Pancakes",
          ingredientLines: ["For the batter:", "100 g plain flour", "2 eggs", "300 ml milk"],
          steps: [{ text: "Whisk.", section: "Batter" }, { text: "Fry." }],
          tags: ["Breakfast", "breakfast", " Quick "],
          sourceUrl: "https://www.Example.com/pancakes?utm_source=x&fbclid=y&page=2#comments",
        },
        principal,
      );
      expect(response.status).toBe(201);
      const recipe = recipeSchema.parse(await response.json());
      expect(recipe).toMatchObject({
        title: "Pancakes",
        servings: 4,
        tags: ["breakfast", "quick"],
        sourceUrl: "https://www.example.com/pancakes?page=2",
        sourceHost: "example.com",
        favorite: false,
      });
      expect(recipe.ingredients[0]).toMatchObject({
        qty: 100,
        unit: "g",
        name: "plain flour",
        section: "For the batter",
      });
      expect(recipe.ingredients.map((ingredient) => ingredient.name)).toEqual([
        "plain flour",
        "eggs",
        "milk",
      ]);
      expect(recipe.steps).toEqual([{ text: "Whisk.", section: "Batter" }, { text: "Fry." }]);
    }
  });

  // LST-10: a recipe's flour is the list's flour, so each saved line names the product its key finds, or a new one.
  it("LST-10: links each line to its product on create and change; a merge moves the link and a delete drops it", async () => {
    const lines = async (id: string) =>
      recipeSchema
        .parse(await (await one("GET", id)).json())
        .ingredients.map((line) => [line.name, line.productId]);
    const scones = recipeSchema.parse(
      await (
        await post({ title: "Scones", ingredientLines: ["250 g plain flour", "2 Eggs", "!!"] })
      ).json(),
    );
    const [flour, eggs, nothing] = scones.ingredients.map((line) => line.productId);
    expect(flour).toEqual(expect.any(String));
    // A line that names nothing readable stays text.
    expect(nothing).toBeNull();
    const omelette = recipeSchema.parse(
      await (await post({ title: "Omelette", ingredientLines: ["3 eggs"] })).json(),
    );
    expect(omelette.ingredients[0]?.productId).toBe(eggs);
    const changed = recipeSchema.parse(
      await (
        await one("PATCH", scones.id, {
          body: { ingredientLines: ["300 g plain flour", "1 cup buttermilk"] },
        })
      ).json(),
    );
    expect(changed.ingredients[0]?.productId).toBe(flour);
    const buttermilk = changed.ingredients[1]?.productId ?? "";
    expect(buttermilk).not.toBe(flour);
    const db = getDb();
    expect(await db.product.findUnique({ where: { id: buttermilk } })).toMatchObject({
      name: "buttermilk",
    });
    await mergeProducts(db, seed.admin, flour ?? "", buttermilk);
    expect(await lines(scones.id)).toEqual([
      ["plain flour", buttermilk],
      ["buttermilk", buttermilk],
    ]);
    await deleteProduct(db, seed.admin, buttermilk);
    // The lines keep their own names and lose the link; another recipe's product is untouched.
    expect(await lines(scones.id)).toEqual([
      ["plain flour", null],
      ["buttermilk", null],
    ]);
    expect(await lines(omelette.id)).toEqual([["eggs", eggs]]);
  });

  // #1014 linked these to no product; LST-12 links each thing they name, so neither becomes a "salt and pepper" product.
  it("LST-12: links a line naming several staples to each of them", async () => {
    const stew = recipeSchema.parse(
      await (
        await post({
          title: "Stew",
          ingredientLines: [
            "Fine pink Himalayan salt and freshly ground black pepper, to taste",
            "1/2 teaspoon each kosher salt and black pepper",
            "1 tsp kosher salt",
          ],
        })
      ).json(),
    );
    const names = new Map(
      (await getDb().product.findMany()).map((product) => [product.id, product.name]),
    );
    expect(
      stew.ingredients.map((line) =>
        (line.productIds ?? [line.productId]).map((id) => names.get(id ?? "")),
      ),
    ).toEqual([
      ["Fine pink Himalayan salt", "freshly ground black pepper"],
      ["kosher salt", "black pepper"],
      ["kosher salt"],
    ]);
    expect(await getDb().product.count({ where: { name: { contains: " and " } } })).toBe(0);
  });

  it("refuses a child, a display without a PIN, and the contributor", async () => {
    expect(await (await post({ title: "x" }, seed.child)).json()).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect(await (await post({ title: "x" }, seed.display)).json()).toMatchObject({
      code: "pin_required",
    });
    expect((await post({ title: "x" }, seed.contributor)).status).toBe(403);
  });

  it("answers 400 for more than 200 lines, and 409 for an id already used", async () => {
    const lines = Array.from({ length: 201 }, (_, n) => `${String(n)} g flour`);
    expect((await post({ title: "Too much", ingredientLines: lines })).status).toBe(400);
    const id = "0190f3a0-0000-7000-8000-0000000000aa";
    expect((await post({ id, title: "First" })).status).toBe(201);
    expect(await (await post({ id, title: "Second" })).json()).toMatchObject({
      status: 409,
      code: "exists",
    });
  });

  it("MEAL-3: changes a favourite and a link, normalizing it, and clears the link with null", async () => {
    const { id } = recipeSchema.parse(await (await post({ title: "Soup" })).json());
    const favourite = recipeSchema.parse(
      await (await one("PATCH", id, { body: { favorite: true } })).json(),
    );
    expect(favourite).toMatchObject({ favorite: true, title: "Soup" });
    const linked = recipeSchema.parse(
      await (
        await one("PATCH", id, { body: { sourceUrl: "https://soup.example/x?mc_cid=1&gclid=2" } })
      ).json(),
    );
    expect(linked).toMatchObject({
      sourceUrl: "https://soup.example/x",
      sourceHost: "soup.example",
    });
    const cleared = recipeSchema.parse(
      await (await one("PATCH", id, { body: { sourceUrl: null } })).json(),
    );
    expect(cleared).toMatchObject({ sourceUrl: null, sourceHost: null, favorite: true });
    const box = recipesResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/recipes", { principal: seed.child })).json(),
    );
    // Favourites first, then by title.
    expect(box[0]).toMatchObject({ title: "Soup", favorite: true });
    expect(box.find((summary) => summary.title === "Pancakes")?.ingredientNames).toEqual([
      "plain flour",
      "eggs",
      "milk",
    ]);
  });

  it("deletes softly for those who may, answering 204, then 404", async () => {
    const { id } = recipeSchema.parse(await (await post({ title: "Short-lived" })).json());
    expect((await one("DELETE", id, { principal: seed.child })).status).toBe(403);
    expect((await one("DELETE", id, { principal: seed.display })).status).toBe(403);
    expect((await one("DELETE", id)).status).toBe(204);
    expect((await one("GET", id)).status).toBe(404);
    expect((await one("PATCH", id, { body: { favorite: true } })).status).toBe(404);
    expect((await one("DELETE", id)).status).toBe(404);
    expect(await getDb().recipe.count({ where: { id, deletedAt: { not: null } } })).toBe(1);
  });

  it("announces and audits every write", async () => {
    const { id } = recipeSchema.parse(await (await post({ title: "Announced" })).json());
    await one("PATCH", id, { body: { notes: "Good with bread." } });
    await one("DELETE", id);
    await vi.waitFor(() => {
      expect(
        seed.notices.filter(
          (notice) => notice.entities.includes("recipe") && notice.ids?.includes(id),
        ),
      ).toHaveLength(3);
    });
    const actions = await getDb().auditLog.findMany({
      where: { entityId: id },
      select: { action: true },
    });
    expect(actions.map((row) => row.action).sort()).toEqual([
      "recipe.create",
      "recipe.delete",
      "recipe.update",
    ]);
  });

  it("MEAL-3: shows a linked photo's addresses, served by the media route, and unlinks it with photoId null", async () => {
    const { id } = recipeSchema.parse(await (await post({ title: "With a photo" })).json());
    expect(recipeSchema.parse(await (await one("GET", id)).json()).photo).toBeNull();
    const jpeg = await sharp({
      create: { width: 800, height: 600, channels: 3, background: "#996633" },
    })
      .jpeg()
      .toBuffer();
    const stored = await storeRecipePhoto(getDb(), new Uint8Array(jpeg), {
      sourceRef: null,
    });
    await getDb().recipe.update({ where: { id }, data: { photoId: stored.id } });

    const recipe = recipeSchema.parse(await (await one("GET", id)).json());
    expect(recipe.photo).toEqual({
      id: stored.id,
      displayUrl: `/api/v1/media/${stored.displayKey}`,
      thumbUrl: `/api/v1/media/${stored.thumbKey}`,
      width: 800,
      height: 600,
    });
    const box = recipesResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/recipes", { principal: seed.adult })).json(),
    );
    expect(box.find((summary) => summary.id === id)?.photo?.thumbUrl).toBe(recipe.photo?.thumbUrl);
    const key = (recipe.photo?.thumbUrl ?? "").replace("/api/v1/media/", "");
    const media = await call(MEDIA, "GET", `/api/v1/media/${key}`, {
      principal: seed.display,
      params: { key },
    });
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toBe("image/webp");
    await media.body?.cancel();

    const unlinked = recipeSchema.parse(
      await (await one("PATCH", id, { body: { photoId: null } })).json(),
    );
    expect(unlinked.photo).toBeNull();
    expect((await getDb().recipe.findUniqueOrThrow({ where: { id } })).photoId).toBeNull();
  }, 30_000);
});
