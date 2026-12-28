// import-url.int.test.ts: POST /api/v1/recipes/import-url against a 127.0.0.1 server (allowlisted) that serves the
// saved recipe pages with their image addresses pointed back at it, generates the images, and records every request.

// With import off nothing is fetched; with it on, recipes import with their photos stored here (a TikTok's, an
// Instagram reel's, a Facebook reel's, and a YouTube Short's from their captions), pages without recipe data prefill
// manual entry, failures give their codes, a bad image doesn't stop a recipe, duplicates and limits are refused, and
// only those who may add recipes can.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";

import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  AttemptLimiter,
  getDb,
  importRecipeFromUrl,
  resolvePhotoPath,
  type Principal,
} from "@app/core";
import { recipeImportResultSchema, type RecipeImportResult } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const FIXTURES = new URL(
  "../../../../../../../../packages/core/src/recipes/fixtures/",
  import.meta.url,
);
const TIMEOUT = 60_000;

/**
 * A signed-in principal's login, as the hour's limits and what was read name them.
 *
 * @param principal - A user.
 * @returns Its login's id.
 */
const userIdOf = (principal: Principal) => (principal.kind === "user" ? principal.userId : "");

let seed: EventSeed;
let server: http.Server;
let base = "";
let jpeg: Buffer;
const requests: string[] = [];

/**
 * A saved page, its image addresses pointed at the local server so photos download from here.
 *
 * @param name - The fixture's file name.
 * @returns The page's bytes.
 */
function fixture(name: string): Buffer {
  const bytes = readFileSync(new URL(name, FIXTURES));
  // windows-1252 must keep its bytes; only UTF-8 pages are rewritten.
  if (name === "windows-1252.html") return bytes;
  return Buffer.from(
    bytes
      .toString("utf8")
      .replaceAll(
        "https:\\/\\/kitchen.example.com\\/wp-content\\/uploads\\/2032\\/03\\/",
        `${base.replaceAll("/", "\\/")}\\/img\\/`,
      )
      .replaceAll("https://kitchen.example.com/wp-content/uploads/2032/03/", `${base}/img/`)
      .replaceAll("https://www.dotdash.example/thmb/", `${base}/thmb/`)
      // TikTok's data writes each slash as \u002F.
      .replaceAll(
        "https:\\u002F\\u002Fcdn.tiktok.example\\u002Fobj\\u002F",
        `${base.replaceAll("/", "\\u002F")}\\u002Fimg\\u002F`,
      )
      // Instagram's data writes each slash as \/; its meta tags and Facebook's write them plain.
      .replaceAll(
        "https:\\/\\/cdn.instagram.example\\/v\\/",
        `${base.replaceAll("/", "\\/")}\\/img\\/`,
      )
      .replaceAll("https://cdn.instagram.example/v/", `${base}/img/`)
      .replaceAll("https://cdn.facebook.example/v/", `${base}/img/`)
      // YouTube's player data writes its slashes plain.
      .replaceAll("https://img.youtube.example/vi/", `${base}/img/`),
  );
}

/**
 * A page whose recipe names two images that both fail: one redirecting to the metadata address, one SVG.
 *
 * @returns The page.
 */
const BAD_PHOTOS = () =>
  `<!doctype html><title>Plain toast</title><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Plain toast",
    image: [`${base}/img-to-metadata.jpg`, `${base}/drawing.svg`],
    recipeIngredient: ["2 slices bread"],
    recipeInstructions: "Toast the bread.",
  })}</script>`;

beforeAll(async () => {
  seed = await seedCalendar();
  jpeg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#c87830" } })
    .jpeg()
    .toBuffer();
  server = http.createServer((request, response) => {
    const path = request.url ?? "/";
    requests.push(path);
    // The special images first, then images before pages: a page's relative image (`images/x.jpg`) resolves under
    // /page/.
    if (path === "/img-to-metadata.jpg") {
      response.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" }).end();
    } else if (/\.(jpe?g|png)(?:\?|$)/.test(path)) {
      response.writeHead(200, { "Content-Type": "image/jpeg" }).end(jpeg);
    } else if (path.startsWith("/page/")) {
      const name = path.slice("/page/".length);
      response.writeHead(200, { "Content-Type": "text/html" }).end(fixture(name));
    } else if (path === "/bad-photos") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(BAD_PHOTOS());
    } else if (path === "/drawing.svg") {
      response
        .writeHead(200, { "Content-Type": "image/jpeg" })
        .end('<svg xmlns="http://www.w3.org/2000/svg"/>');
    } else if (path === "/status/404" || path === "/status/403") {
      response.writeHead(Number(path.slice(-3))).end();
    } else if (path === "/big") {
      response
        .writeHead(200, { "Content-Type": "text/html", "Content-Length": String(9 * 1024 * 1024) })
        .end();
    } else if (path === "/json") {
      response.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    } else if (path !== "/slow") {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await seed.listener.stop();
  await getDb().$disconnect();
});

/**
 * Imports a link through the route.
 *
 * @param url - The link.
 * @param principal - Who imports; the adult by default.
 * @returns The response.
 */
const post = (url: string, principal: Principal | undefined = seed.adult) =>
  call(POST, "POST", "/api/v1/recipes/import-url", { principal, body: { url } });

/**
 * Imports a link and reads the result.
 *
 * @param url - The link.
 * @param principal - Who imports.
 * @returns The status and the result.
 */
async function imported(
  url: string,
  principal?: Principal,
): Promise<{ status: number; result: RecipeImportResult }> {
  const response = await post(url, principal);
  const body: unknown = await response.json();
  const result = recipeImportResultSchema.parse(body);
  return { status: response.status, result };
}

/**
 * The problem code an import fails with.
 *
 * @param url - The link.
 * @returns The status and code.
 */
async function failure(url: string): Promise<[number, string]> {
  const response = await post(url);
  const problem = (await response.json()) as { code?: string };
  return [response.status, problem.code ?? ""];
}

const setImport = (on: boolean) =>
  getDb().household.updateMany({ data: { settings: { recipeImport: on } } });

describe("POST /api/v1/recipes/import-url", () => {
  it("MEAL-3: with recipe import off, an import answers 422 import_disabled and fetches nothing", async () => {
    requests.length = 0;
    expect(await failure(`${base}/page/wprm-yoast-graph.html`)).toEqual([422, "import_disabled"]);
    expect(requests).toEqual([]);
    expect((await post(`${base}/page/wprm-yoast-graph.html`, seed.child)).status).toBe(403);
    await setImport(true);
  });

  it(
    "MEAL-3: imports WP Recipe Maker with its photo stored here, served from this origin",
    async () => {
      const { status, result } = await imported(`${base}/page/wprm-yoast-graph.html`);
      expect(status).toBe(201);
      if (result.status !== "imported") throw new Error("Imported.");
      expect(result).toMatchObject({ photo: "stored", servingsGuessed: false });
      expect(result.recipe).toMatchObject({
        title: "Lemon Roast Chicken",
        servings: 4,
        sourceUrl: "https://kitchen.example.com/lemon-roast-chicken/",
        sourceHost: "kitchen.example.com",
        totalMinutes: 95,
      });
      expect(result.recipe.ingredients.map((ingredient) => ingredient.name)).toContain("lemons");
      expect(result.recipe.steps[0]).toEqual({
        text: "Heat the oven to 200°C (180°C fan).",
        section: "Prepare the chicken",
      });
      const { photo } = result.recipe;
      expect(photo?.displayUrl).toMatch(/^\/api\/v1\/media\/[0-9a-f-]{36}\.display\.webp$/);
      expect(
        (await stat(resolvePhotoPath((photo?.displayUrl ?? "").replace("/api/v1/media/", ""))))
          .size,
      ).toBeGreaterThan(0);
      // The largest image was tried first, with the page as Referer.
      expect(requests).toContain("/img/lemon-roast-chicken.jpg");
    },
    TIMEOUT,
  );

  it.each(["dotdash-array.html", "microdata-lazy.html", "data-vocabulary.html"])(
    "MEAL-3: imports %s",
    async (name) => {
      const { status, result } = await imported(`${base}/page/${name}`);
      expect(status).toBe(201);
      expect(result).toMatchObject({ status: "imported", photo: "stored" });
    },
    TIMEOUT,
  );

  it(
    "MEAL-3: imports a TikTok's recipe from its caption, with its cover as the photo and the post as its source",
    async () => {
      requests.length = 0;
      const { status, result } = await imported(`${base}/page/tiktok-caption.html`);
      expect(status).toBe(201);
      if (result.status !== "imported") throw new Error("Imported.");
      expect(result).toMatchObject({ photo: "stored", servingsGuessed: false });
      expect(result.recipe).toMatchObject({
        title: "Creamy Tomato Gnocchi",
        servings: 2,
        sourceUrl: "https://www.tiktok.com/@lantern.kitchen/video/7400000000000000001",
        sourceHost: "tiktok.com",
      });
      expect(result.recipe.ingredients.at(-1)).toMatchObject({ section: "To serve" });
      expect(result.recipe.steps).toHaveLength(4);
      // The original cover, without TikTok's logo, is tried first.
      expect(requests).toEqual(["/page/tiktok-caption.html", "/img/gnocchi-origin.jpeg"]);
      // FB-5: what was read is kept beside the recipe, with the caption, for comparing its first save.
      const kept = await getDb().recipeImportRead.findFirstOrThrow({
        where: { recipeId: result.recipe.id },
      });
      expect(kept).toMatchObject({ outcome: "imported", importer: `user:${userIdOf(seed.adult)}` });
      expect(kept.caption).toContain("Creamy Tomato Gnocchi");
      expect(kept.read).toMatchObject({ title: "Creamy Tomato Gnocchi", servings: 2, photo: true });
      // A caption without a recipe opens manual entry with the caption in its notes.
      expect((await imported(`${base}/page/tiktok-no-recipe.html`)).result).toEqual({
        status: "no_recipe",
        title: "Full recipe on my blog, link in bio!",
        sourceUrl: `${base}/page/tiktok-no-recipe.html`,
        ingredientLines: [],
        steps: [],
        notes: "Full recipe on my blog, link in bio! 🍝✨",
      });
      // FB-5: and for one with no recipe, waiting for the manual entry's save.
      expect(
        await getDb().recipeImportRead.findFirstOrThrow({
          where: { link: `${base}/page/tiktok-no-recipe.html` },
        }),
      ).toMatchObject({
        outcome: "no_recipe",
        recipeId: null,
        caption: "Full recipe on my blog, link in bio! 🍝✨",
      });
    },
    TIMEOUT,
  );

  it(
    "MEAL-3: imports an Instagram reel's and a Facebook reel's recipes from their captions, with their covers",
    async () => {
      requests.length = 0;
      const instagram = await imported(`${base}/page/instagram-reel.html`);
      expect(instagram.status).toBe(201);
      if (instagram.result.status !== "imported") throw new Error("Imported.");
      expect(instagram.result).toMatchObject({ photo: "stored", servingsGuessed: false });
      expect(instagram.result.recipe).toMatchObject({
        title: "5-Minute Peanut Noodles",
        servings: 2,
        sourceUrl: "https://www.instagram.com/reel/DLanternRe1/",
        sourceHost: "instagram.com",
      });
      // The largest picture is tried first.
      expect(requests).toEqual(["/page/instagram-reel.html", "/img/noodles-1080.jpg"]);

      const facebook = await imported(`${base}/page/facebook-reel.html`);
      if (facebook.result.status !== "imported") throw new Error("Imported.");
      expect(facebook.result).toMatchObject({ photo: "stored" });
      expect(facebook.result.recipe).toMatchObject({
        title: "Garlic Lemon Prawns",
        sourceUrl: "https://www.facebook.com/reel/1900000000000001/",
        sourceHost: "facebook.com",
      });
      expect(facebook.result.recipe.steps).toHaveLength(3);

      // A description cut off, without the rest in the data, opens manual entry with what it has.
      expect((await imported(`${base}/page/facebook-cut.html`)).result).toMatchObject({
        status: "no_recipe",
        title: "Weeknight Chicken Adobo",
        ingredientLines: ["1 kg chicken thighs", "½ cup soy sauce", "⅓ cup vinegar"],
      });
    },
    TIMEOUT,
  );

  it(
    "MEAL-3: imports a YouTube Short's recipe from its description, titled by the video, with its portrait cover",
    async () => {
      requests.length = 0;
      // The admin imports this one, so the adult's imports stay within the hour's limit for the tests after it.
      const short = await imported(`${base}/page/youtube-short.html`, seed.admin);
      expect(short.status).toBe(201);
      if (short.result.status !== "imported") throw new Error("Imported.");
      expect(short.result).toMatchObject({ photo: "stored", servingsGuessed: false });
      expect(short.result.recipe).toMatchObject({
        title: "Sticky Sesame Tofu",
        servings: 2,
        sourceUrl: "https://www.youtube.com/shorts/LanternTst1",
        sourceHost: "youtube.com",
      });
      expect(short.result.recipe.steps).toHaveLength(3);
      // The largest cover in the Short's own shape is tried first.
      expect(requests).toEqual([
        "/page/youtube-short.html",
        "/img/LanternTst1/oardefault.jpg?sqp=large&rs=d",
      ]);
    },
    TIMEOUT,
  );

  it("MEAL-3: answers no_recipe with the page's title, link, and any lines and steps, saving nothing", async () => {
    const before = await getDb().recipe.count();
    const headings = await imported(`${base}/page/headings-only.html`);
    expect(headings.status).toBe(200);
    expect(headings.result).toMatchObject({
      status: "no_recipe",
      title: "Nan's shortbread",
      sourceUrl: `${base}/page/headings-only.html`,
      ingredientLines: [
        "175g plain flour",
        "115g butter, softened",
        "55g caster sugar, plus extra to sprinkle",
      ],
    });
    expect((await imported(`${base}/page/no-recipe.html`)).result).toMatchObject({
      status: "no_recipe",
      title: "Ten things to do with leftover rice",
      ingredientLines: [],
      steps: [],
    });
    // A page in windows-1252 arrives with its accents intact.
    expect((await imported(`${base}/page/windows-1252.html`)).result).toMatchObject({
      title: "Crème brûlée",
    });
    expect(await getDb().recipe.count()).toBe(before);
  });

  it("MEAL-3: gives each failure its code", async () => {
    expect(await failure(`${base}/status/404`)).toEqual([422, "not_found"]);
    expect(await failure(`${base}/status/403`)).toEqual([422, "forbidden"]);
    expect(await failure(`${base}/big`)).toEqual([422, "too_large"]);
    expect(await failure(`${base}/json`)).toEqual([422, "not_html"]);
    expect(await failure("ftp://example.com/recipe")).toEqual([422, "invalid_link"]);
    expect(await failure(`https://example.com/${"x".repeat(2100)}`)).toEqual([422, "invalid_link"]);
    const limiter = new AttemptLimiter(100, 3600);
    await expect(
      importRecipeFromUrl(getDb(), seed.adult, `${base}/slow`, {
        version: "test",
        limiter,
        pageTimeoutMs: 300,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
    await expect(
      importRecipeFromUrl(getDb(), seed.adult, `${base}/page/no-recipe.html`, {
        version: "test",
        limiter,
        allowPrivateHosts: [],
      }),
    ).rejects.toMatchObject({ code: "private_address" });
  });

  it(
    "MEAL-3: saves the recipe when its images fail: one redirecting to the metadata address, one an SVG",
    async () => {
      const { status, result } = await imported(`${base}/bad-photos`);
      expect(status).toBe(201);
      expect(result).toMatchObject({ status: "imported", photo: "failed", servingsGuessed: true });
      if (result.status !== "imported") throw new Error("Imported.");
      expect(result.recipe).toMatchObject({ title: "Plain toast", servings: 4, photo: null });
    },
    TIMEOUT,
  );

  it("MEAL-3: answers exists for a link already imported, fetching nothing", async () => {
    requests.length = 0;
    const { status, result } = await imported(`${base}/bad-photos?utm_source=newsletter`);
    expect(status).toBe(200);
    expect(result).toMatchObject({ status: "exists", recipe: { title: "Plain toast" } });
    expect(requests).toEqual([]);
  });

  it(
    "answers 401 without credentials, 403 for a child, a display, and the contributor, and 201 for an elevated display",
    async () => {
      const anonymous = await call(POST, "POST", "/api/v1/recipes/import-url", {
        body: { url: `${base}/page/tasty-recipes.html` },
      });
      expect(anonymous.status).toBe(401);
      expect((await post(`${base}/page/tasty-recipes.html`, seed.child)).status).toBe(403);
      expect(
        await (await post(`${base}/page/tasty-recipes.html`, seed.display)).json(),
      ).toMatchObject({
        code: "pin_required",
      });
      expect((await post(`${base}/page/tasty-recipes.html`, seed.contributor)).status).toBe(403);
      const elevated: Principal = {
        kind: "device-elevated",
        deviceId: "display-1",
        memberId: seed.ids.adult,
        role: "adult",
      };
      expect((await post(`${base}/page/tasty-recipes.html`, elevated)).status).toBe(201);
    },
    TIMEOUT,
  );

  it("MEAL-3: refuses the 21st import in an hour with 422 too_many_imports", async () => {
    // A person of their own, so the other tests' imports don't count; each of these is a duplicate, fetching nothing.
    const busy: Principal = { ...seed.admin, kind: "user", userId: "busy-importer" } as Principal;
    for (let n = 0; n < 20; n += 1) {
      expect((await post(`${base}/bad-photos`, busy)).status).toBe(200);
    }
    const refused = await post(`${base}/bad-photos`, busy);
    expect(await refused.json()).toMatchObject({ status: 422, code: "too_many_imports" });
  });

  it("announces and audits each import", async () => {
    await vi.waitFor(() => {
      expect(seed.notices.some((notice) => notice.entities.includes("recipe"))).toBe(true);
    });
    expect(await getDb().auditLog.count({ where: { action: "recipe.import" } })).toBe(10);
  });
});
