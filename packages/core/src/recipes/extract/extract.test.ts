// extract.test.ts: a recipe read from each saved page, hand-made in the shapes the big recipe plugins and sites write
// (fixtures/README.md).

// Yoast's graph with WP Recipe Maker, Tasty Recipes, Create by Mediavine, Dotdash's array, a Next.js body, broken
// JSON-LD, several recipes on one page, a <base> on another host, microdata with lazy images, data-vocabulary.org,
// headings only, no recipe at all, and TikTok, Instagram, Facebook, and YouTube posts whose captions hold the recipe.
// Expected values come from the fixtures' design, not from running the code. No network.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { captionPostOf, extractRecipe } from "./extract";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

describe("extractRecipe", () => {
  it("MEAL-3: reads WP Recipe Maker's recipe from Yoast's graph, with sections and @id images", async () => {
    const page = "https://kitchen.example.com/lemon-roast-chicken/";
    const uploads = "https://kitchen.example.com/wp-content/uploads/2032/03/";
    expect(await extractRecipe(fixture("wprm-yoast-graph.html"), page)).toEqual({
      found: true,
      title: "Lemon Roast Chicken",
      ingredientLines: [
        "1.6 kg whole chicken",
        "2 lemons",
        "4 cloves garlic",
        "1 tbsp fresh thyme leaves",
        "2 tbsp olive oil",
        "1 ½ tsp sea salt",
      ],
      steps: [
        { text: "Heat the oven to 200°C (180°C fan).", section: "Prepare the chicken" },
        {
          text: "Halve the lemons and push them into the chicken with the garlic.",
          section: "Prepare the chicken",
        },
        { text: "Rub with oil, thyme & salt, then roast for 1 hour 20 minutes.", section: "Roast" },
        { text: "Rest for 15 minutes before carving. Don’t skip it.", section: "Roast" },
      ],
      prepMinutes: 15,
      cookMinutes: 80,
      totalMinutes: 95,
      servings: 4,
      yieldText: "4 people",
      // The 1200×800 ImageObject, then the crops by area; og:image is the same picture.
      imageUrls: [
        `${uploads}lemon-roast-chicken.jpg`,
        `${uploads}lemon-roast-chicken-500x500.jpg`,
        `${uploads}lemon-roast-chicken-500x375.jpg`,
        `${uploads}lemon-roast-chicken-480x270.jpg`,
      ],
      tags: ["Main Course", "British", "roast chicken", "lemon", "Sunday lunch"],
      canonicalUrl: page,
    });
  });

  it("MEAL-3: reads Tasty Recipes, putting the original image above its crops", async () => {
    const uploads = "https://bakes.example.org/wp-content/uploads/2032/01/";
    const recipe = await extractRecipe(
      fixture("tasty-recipes.html"),
      "https://bakes.example.org/chewy-chocolate-chip-cookies/",
    );
    expect(recipe).toMatchObject({
      found: true,
      title: "Chewy Chocolate Chip Cookies",
      prepMinutes: 15,
      cookMinutes: 12,
      totalMinutes: 27,
      servings: 24,
      yieldText: "24 cookies",
      imageUrls: [
        `${uploads}cookies-scaled.jpg`,
        `${uploads}cookies-scaled-320x180.jpg`,
        `${uploads}cookies-scaled-260x195.jpg`,
        `${uploads}cookies-scaled-225x225.jpg`,
      ],
      tags: ["Dessert", "American", "cookies", "chocolate chip", "baking"],
    });
    if (!recipe.found) throw new Error("A recipe is there.");
    expect(recipe.ingredientLines).toHaveLength(9);
    expect(recipe.ingredientLines[7]).toBe("½ tsp salt");
    expect(recipe.steps.at(-1)).toEqual({ text: "Bake spoonfuls at 180°C for 10–12 minutes." });
  });

  it("MEAL-3: reads Create by Mediavine: HTML in steps, a bare-number yield, a total time alone, eight tags", async () => {
    const recipe = await extractRecipe(
      fixture("mediavine-create.html"),
      "https://www.example-eats.com/recipes/shakshuka/",
    );
    expect(recipe).toMatchObject({
      found: true,
      title: "Shakshuka",
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: 45,
      servings: 6,
      yieldText: null,
      tags: [
        "Breakfast",
        "Middle Eastern",
        "eggs",
        "tomatoes",
        "brunch",
        "one pan",
        "vegetarian",
        "gluten free",
      ],
    });
    if (!recipe.found) throw new Error("A recipe is there.");
    expect(recipe.steps.map((step) => step.text)).toEqual([
      "Heat the oil in a large frying pan and soften the onion and pepper for 8 minutes.",
      "Stir in the garlic and spices, then the tomatoes. Simmer for 15 minutes. Season to taste.",
      "Make six hollows and crack in the eggs. Cover and cook for 8–10 minutes.",
      "Scatter with coriander and serve.",
    ]);
    expect(recipe.imageUrls.map((url) => url.replace(/^.*shakshuka-/, ""))).toEqual([
      "735x1102.jpg",
      "720x720.jpg",
      "720x540.jpg",
      "720x405.jpg",
    ]);
  });

  it("MEAL-3: reads Dotdash's array, where Recipe is one of two types", async () => {
    expect(
      await extractRecipe(
        fixture("dotdash-array.html"),
        "https://www.dotdash.example/recipe/12345/creamy-tomato-pasta/",
      ),
    ).toMatchObject({
      found: true,
      title: "Creamy Tomato Pasta",
      ingredientLines: [
        "12 ounces penne pasta",
        "2 tablespoons butter",
        "1 (14.5 ounce) can crushed tomatoes",
        "½ cup heavy cream",
        "¼ cup grated Parmesan cheese",
        "salt and ground black pepper to taste",
      ],
      steps: [
        {
          text: "Bring a large pot of lightly salted water to a boil. Cook penne until al dente, about 11 minutes; drain.",
        },
        {
          text: "Melt butter in a saucepan over medium heat; stir in tomatoes and simmer 5 minutes.",
        },
        { text: "Stir in cream and Parmesan; season with salt and pepper. Toss with pasta." },
      ],
      prepMinutes: 10,
      cookMinutes: 20,
      totalMinutes: 30,
      servings: 4,
      yieldText: "4 servings",
      imageUrls: [
        "https://www.dotdash.example/thmb/abc=/1500x0/filters:no_upscale():max_bytes(150000):strip_icc()/creamy-tomato-pasta.jpg",
        "https://www.dotdash.example/thmb/og=/1200x630/creamy-tomato-pasta-og.jpg",
      ],
      tags: ["Dinner", "Italian"],
    });
  });

  it("MEAL-3: reads JSON-LD in a Next.js body, never __NEXT_DATA__, and splits text instructions", async () => {
    const page = "https://next.example.dev/recipes/garlic-noodles";
    expect(await extractRecipe(fixture("nextjs-body.html"), page)).toEqual({
      found: true,
      title: "Garlic Noodles",
      ingredientLines: [
        "200 g egg noodles",
        "4 tbsp butter",
        "8 garlic cloves, finely chopped",
        "2 tbsp oyster sauce",
        "1 tbsp soy sauce",
        "2 spring onions, sliced",
      ],
      steps: [
        { text: "Cook the noodles, then drain." },
        { text: "Melt the butter and fry the garlic until golden." },
        { text: "Stir in the oyster and soy sauces." },
        { text: "Toss with the noodles and top with spring onions." },
      ],
      prepMinutes: 10,
      cookMinutes: 15,
      // No totalTime: prep and cook added.
      totalMinutes: 25,
      servings: 2,
      yieldText: null,
      imageUrls: ["https://next.example.dev/images/garlic-noodles.jpg"],
      tags: ["noodles", "garlic", "quick"],
      // No canonical link: the address it was fetched from.
      canonicalUrl: page,
    });
  });

  it("MEAL-3: repairs broken JSON-LD and skips the block that can't be saved", async () => {
    expect(
      await extractRecipe(
        fixture("broken-jsonld.html"),
        "https://broken.example.com/flapjacks.html",
      ),
    ).toMatchObject({
      found: true,
      title: "Golden Syrup Flapjacks",
      ingredientLines: [
        "250g rolled oats",
        "125g butter",
        "125g light brown sugar",
        "4 tbsp golden syrup",
      ],
      steps: [
        { text: "Melt the butter, sugar and syrup." },
        { text: "Stir in the oats." },
        { text: "Bake at 180°C for 25 minutes." },
      ],
      totalMinutes: 35,
      servings: 12,
      yieldText: "12 squares",
      imageUrls: ["https://broken.example.com/img/flapjacks.jpg"],
      tags: ["baking", "oats", "traybake"],
    });
  });

  it("MEAL-3: chooses the page's own recipe by address, else the first with ingredients", async () => {
    const html = fixture("two-recipes.html");
    expect(await extractRecipe(html, "https://recipes.example.com/pancakes")).toMatchObject({
      title: "Pancakes",
      steps: [{ text: "Whisk to a batter." }, { text: "Fry thin pancakes in butter." }],
    });
    expect(await extractRecipe(html, "https://recipes.example.com/brunch")).toMatchObject({
      title: "Waffles",
    });
  });

  it("MEAL-3: resolves images against <base>, keeps http(s) only, and reads every instruction shape", async () => {
    expect(
      await extractRecipe(
        fixture("relative-image-base.html"),
        "https://soup.example.com/recipes/leek-and-potato-soup",
      ),
    ).toEqual({
      found: true,
      title: "Leek and Potato Soup",
      ingredientLines: [
        "30g butter",
        "3 leeks, sliced",
        "1 onion, chopped",
        "500g floury potatoes, diced",
        "1.2 litres vegetable stock",
      ],
      steps: [
        { text: "Sweat the leeks and onion in the butter for 10 minutes." },
        { text: "Keep the heat low so they don't brown." },
        { text: "Add the potatoes and stock; simmer for 20 minutes." },
        { text: "Blend until smooth and season." },
      ],
      prepMinutes: 15,
      cookMinutes: 30,
      totalMinutes: 45,
      servings: 6,
      yieldText: "6 bowls",
      imageUrls: [
        "https://cdn.example.net/site/img/leek-soup.jpg",
        "https://cdn.example.net/thumbs/leek-soup.jpg",
        "https://cdn.example.net/site/og/leek-soup.png",
        "https://soup.example.com/tw/leek-soup.jpg",
      ],
      tags: ["Soup"],
      canonicalUrl: "https://soup.example.com/recipes/leek-and-potato-soup",
    });
  });

  it("MEAL-3: reads microdata: not a nested author's name, a lazy image, and properties through itemref", async () => {
    expect(
      await extractRecipe(
        fixture("microdata-lazy.html"),
        "https://lazy.example.com/recipes/chickpea-curry",
      ),
    ).toEqual({
      found: true,
      title: "Chickpea Curry",
      ingredientLines: [
        "1 tbsp vegetable oil",
        "1 onion, finely chopped",
        "2 tbsp curry paste",
        "2 x 400g tins chickpeas, drained",
        "400ml coconut milk",
        "100g spinach",
      ],
      steps: [
        { text: "Soften the onion in the oil for 5 minutes." },
        { text: "Stir in the curry paste, then the chickpeas and coconut milk." },
        { text: "Simmer for 20 minutes, then wilt in the spinach." },
      ],
      prepMinutes: 10,
      cookMinutes: 25,
      totalMinutes: 35,
      servings: 4,
      yieldText: null,
      imageUrls: [
        "https://lazy.example.com/media/chickpea-curry-1200.jpg",
        "https://lazy.example.com/media/chickpea-curry-800.jpg",
      ],
      tags: ["Dinner", "Indian", "vegan", "chickpeas"],
      canonicalUrl: "https://lazy.example.com/recipes/chickpea-curry",
    });
  });

  it("MEAL-3: reads data-vocabulary.org's retired format and its legacy property names", async () => {
    expect(
      await extractRecipe(
        fixture("data-vocabulary.html"),
        "https://old.example.net/recipes/scones.html",
      ),
    ).toMatchObject({
      found: true,
      title: "Cheese Scones",
      ingredientLines: [
        "225g self-raising flour",
        "50g butter",
        "100g mature Cheddar, grated",
        "150ml milk",
      ],
      steps: [
        { text: "Heat the oven to 220°C." },
        { text: "Rub the butter into the flour, then stir in most of the cheese." },
        { text: "Add the milk, pat out, cut into rounds & top with the rest of the cheese." },
        { text: "Bake for 12 minutes." },
      ],
      prepMinutes: 15,
      cookMinutes: 12,
      totalMinutes: 27,
      servings: 8,
      yieldText: "8 scones",
      imageUrls: ["https://old.example.net/recipes/images/cheese-scones.jpg"],
    });
  });

  it("MEAL-3: prefills manual entry from the headings of a page with no structured data", async () => {
    expect(
      await extractRecipe(
        fixture("headings-only.html"),
        "https://blog.example.org/2032/04/nans-shortbread/",
      ),
    ).toEqual({
      found: false,
      title: "Nan's shortbread",
      ingredientLines: [
        "175g plain flour",
        "115g butter, softened",
        "55g caster sugar, plus extra to sprinkle",
      ],
      steps: [
        { text: "Heat the oven to 160°C." },
        { text: "Rub the butter into the flour and sugar until it clumps, then knead briefly." },
        { text: "Press into a tin, prick all over, and bake for 35 minutes." },
      ],
    });
  });

  it("MEAL-3: answers with only the page's title when it has no recipe", async () => {
    expect(
      await extractRecipe(
        fixture("no-recipe.html"),
        "https://kitchen.example.com/leftover-rice-ideas/",
      ),
    ).toEqual({ found: false, title: "Ten things to do with leftover rice" });
    // No card titles: the <title>, its entities decoded (this page is windows-1252, read here as Latin-1).
    const latin = readFileSync(new URL("../fixtures/windows-1252.html", import.meta.url), "latin1");
    expect(await extractRecipe(latin, "https://example.fr/creme-brulee")).toEqual({
      found: false,
      title: "Crème brûlée",
    });
  });
  it("MEAL-3: reads a TikTok video's recipe from its caption, with the original cover and the post's own link", async () => {
    // The share link's tracking (`_r`, `_t`) goes: the recipe's source is the post's address.
    const page = "https://www.tiktok.com/@lantern.kitchen/video/7400000000000000001?_r=1&_t=share";
    expect(await extractRecipe(fixture("tiktok-caption.html"), page)).toEqual({
      found: true,
      title: "Creamy Tomato Gnocchi",
      ingredientLines: [
        "500g potato gnocchi",
        "1 tbsp olive oil",
        "2 cloves of garlic, crushed",
        "400g tin of chopped tomatoes",
        "Salt & pepper",
        "100ml double cream (or crème fraîche)",
        "To serve:",
        "Basil leaves",
        "Grated parmesan",
      ],
      steps: [
        { text: "Fry the gnocchi in the oil until golden, about 5 minutes." },
        { text: "Add the garlic for a minute, then the tomatoes. Simmer for 10 minutes." },
        { text: "Stir in the cream and season." },
        { text: "Top with basil and parmesan! Serves 2" },
      ],
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: null,
      servings: 2,
      yieldText: null,
      imageUrls: [
        "https://cdn.tiktok.example/obj/gnocchi-origin.jpeg",
        "https://cdn.tiktok.example/obj/gnocchi-cover.jpeg",
      ],
      tags: [],
      canonicalUrl: "https://www.tiktok.com/@lantern.kitchen/video/7400000000000000001",
      // FB-5: the caption it was read from, kept beside what was read.
      caption: expect.stringContaining("Creamy Tomato Gnocchi") as string,
    });
  });

  it("MEAL-3: reads a TikTok photo post's recipe under its headings, with its first picture", async () => {
    const page = "https://www.tiktok.com/@lantern.kitchen/photo/7400000000000000002";
    expect(await extractRecipe(fixture("tiktok-photo-post.html"), page)).toMatchObject({
      found: true,
      title: "Midweek chickpea curry",
      ingredientLines: [
        "1 onion, diced",
        "3 cloves garlic",
        "2 tins chickpeas, drained",
        "1 tin coconut milk",
        "2 tbsp curry paste",
      ],
      steps: [
        { text: "Soften the onion and garlic in a little oil." },
        { text: "Stir in the curry paste for a minute." },
        { text: "Add the chickpeas and coconut milk and simmer for 15 minutes." },
        { text: "Enjoy with rice or naan" },
      ],
      servings: 4,
      imageUrls: ["https://cdn.tiktok.example/obj/curry-1.jpeg"],
      canonicalUrl: page,
    });
  });

  it("MEAL-3: answers a TikTok without a recipe in its caption with the caption, for manual entry", async () => {
    expect(
      await extractRecipe(
        fixture("tiktok-no-recipe.html"),
        "https://www.tiktok.com/@lantern.kitchen/video/7400000000000000003",
      ),
    ).toEqual({
      found: false,
      title: "Full recipe on my blog, link in bio!",
      notes: "Full recipe on my blog, link in bio! 🍝✨",
    });
  });

  it("MEAL-3: reads an Instagram reel's recipe from its caption, with its largest picture and the reel's own link", async () => {
    // The share link's `igsh` goes; the author's other posts on the page are left alone.
    const page = "https://www.instagram.com/reel/DLanternRe1/?igsh=c2hhcmU=";
    expect(await extractRecipe(fixture("instagram-reel.html"), page)).toEqual({
      found: true,
      title: "5-Minute Peanut Noodles",
      ingredientLines: [
        "200g egg noodles",
        "2 tbsp smooth peanut butter",
        "1 tbsp soy sauce",
        "1 tsp chilli oil",
        "1 garlic clove, grated",
        "Splash of noodle water",
        "For garnish:",
        "Spring onions, sliced",
        "Sesame seeds",
      ],
      steps: [
        { text: "Cook the noodles, saving a splash of their water." },
        { text: "Whisk the peanut butter, soy sauce, chilli oil and garlic with the water." },
        { text: "Toss the noodles through the sauce and top with the garnish. Serves 2" },
      ],
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: null,
      servings: 2,
      yieldText: null,
      imageUrls: [
        "https://cdn.instagram.example/v/noodles-1080.jpg",
        "https://cdn.instagram.example/v/noodles-640.jpg",
      ],
      tags: [],
      canonicalUrl: "https://www.instagram.com/reel/DLanternRe1/",
      caption: expect.stringContaining("5-Minute Peanut Noodles") as string,
    });
  });

  it("MEAL-3: saves an Instagram photo post under /p/, and reads a post kept from signed-out readers as none", async () => {
    const reel = fixture("instagram-reel.html");
    const photo = reel.replace('"product_type":"clips"', '"product_type":"carousel_container"');
    expect(await extractRecipe(photo, "https://www.instagram.com/p/DLanternRe1/")).toMatchObject({
      found: true,
      canonicalUrl: "https://www.instagram.com/p/DLanternRe1/",
    });
    // Instagram leaves `if_not_gated_logged_out` null for a post only people signed in may see.
    const gated = reel.replace(
      /"if_not_gated_logged_out":\{.*\},"gating_ruling"/s,
      '"if_not_gated_logged_out":null,"gating_ruling"',
    );
    expect(await extractRecipe(gated, "https://www.instagram.com/reel/DLanternRe1/")).toEqual({
      found: false,
      title: "Lantern Test Kitchen (@lantern.kitchen) • Instagram reel",
    });
  });

  it("MEAL-3: reads a Facebook reel's whole caption from its data when the description is cut off", async () => {
    expect(
      await extractRecipe(
        fixture("facebook-reel.html"),
        "https://www.facebook.com/lantern.kitchen/videos/garlic-lemon-prawns/1900000000000001/",
      ),
    ).toEqual({
      found: true,
      title: "Garlic Lemon Prawns",
      ingredientLines: [
        "1 tbsp oil",
        "¼ cup butter",
        "300g raw prawns, peeled",
        "3 garlic cloves, crushed",
        "Juice of 1 lemon",
        "Salt, as required",
        "⅛ cup parsley, chopped",
      ],
      steps: [
        { text: "Heat the oil and butter in a pan." },
        { text: "Add the prawns and garlic and cook for 3 minutes." },
        { text: "Finish with the lemon juice and parsley. Serves 2" },
      ],
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: null,
      servings: 2,
      yieldText: null,
      imageUrls: ["https://cdn.facebook.example/v/prawns-cover.jpg"],
      tags: [],
      canonicalUrl: "https://www.facebook.com/reel/1900000000000001/",
      caption: expect.stringContaining("Garlic Lemon Prawns") as string,
    });
  });

  it("MEAL-3: only prefills manual entry from a Facebook description cut off when the data lacks the rest", async () => {
    // Saving the start as a recipe would lose its last ingredients and its steps.
    expect(
      await extractRecipe(
        fixture("facebook-cut.html"),
        "https://www.facebook.com/lantern.kitchen/posts/weeknight-chicken-adobo/1900000000000003/",
      ),
    ).toEqual({
      found: false,
      title: "Weeknight Chicken Adobo",
      ingredientLines: ["1 kg chicken thighs", "½ cup soy sauce", "⅓ cup vinegar"],
      notes:
        "Weeknight Chicken Adobo\n\nIngredients\n1 kg chicken thighs\n½ cup soy sauce\n⅓ cup vinegar",
    });
  });

  it("MEAL-3: reads a Facebook description that isn't cut off as the whole caption, and no other site's", async () => {
    const description = "Pancakes\n- 2 eggs\n- 1 cup milk\n1. Whisk.\n2. Fry.";
    const head = (canonical: string) =>
      `<!doctype html><link rel="canonical" href="${canonical}"><meta property="og:description" content="${description}">` +
      `<script type="application/json">${JSON.stringify({ description })}</script>`;
    expect(
      await extractRecipe(
        head("https://www.facebook.com/lantern.kitchen/posts/1/"),
        "https://www.facebook.com/x",
      ),
    ).toMatchObject({
      found: true,
      title: "Pancakes",
      ingredientLines: ["2 eggs", "1 cup milk"],
      steps: [{ text: "Whisk." }, { text: "Fry." }],
    });
    expect(
      await extractRecipe(
        head("https://blog.example.org/pancakes"),
        "https://blog.example.org/pancakes",
      ),
    ).toEqual({
      found: false,
      title: null,
    });
  });

  it("MEAL-3: reads a YouTube Short's recipe from its description, titled by the video, with its portrait cover", async () => {
    // A share link's `is` goes; the description's call to subscribe isn't the title.
    const page = "https://www.youtube.com/shorts/LanternTst1?is=c2hhcmU";
    const covers = "https://img.youtube.example/vi/LanternTst1/";
    expect(await extractRecipe(fixture("youtube-short.html"), page)).toEqual({
      found: true,
      title: "Sticky Sesame Tofu",
      ingredientLines: [
        "400g firm tofu, pressed and cubed",
        "2 tbsp cornflour",
        "2 tbsp neutral oil",
        "For the sauce:",
        "3 tbsp soy sauce",
        "2 tbsp honey",
        "1 tbsp rice vinegar",
        "1 tsp sesame oil",
        "Sesame seeds",
      ],
      steps: [
        { text: "Toss the tofu in the cornflour." },
        { text: "Fry it in the oil until golden on every side, about 8 minutes." },
        { text: "Pour in the sauce and let it bubble until sticky. Top with sesame seeds." },
      ],
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: null,
      servings: 2,
      yieldText: null,
      // The cover in the video's own shape, largest first, then the landscape frames, pillarboxed for a Short.
      imageUrls: [
        `${covers}oardefault.jpg?sqp=large&rs=d`,
        `${covers}oardefault.jpg?sqp=small&rs=c`,
        `${covers}maxresdefault.jpg?sqp=large&rs=b`,
        `${covers}hqdefault.jpg?sqp=small&rs=a`,
      ],
      tags: [],
      canonicalUrl: "https://www.youtube.com/shorts/LanternTst1",
      caption: expect.stringContaining("Subscribe for a new weeknight dinner") as string,
    });
  });

  it("MEAL-3: saves another YouTube video under /watch, and reads no video off youtube.com or behind the bot check", async () => {
    const short = fixture("youtube-short.html");
    const video = short.replaceAll(
      'href="https://www.youtube.com/shorts/LanternTst1"',
      'href="https://www.youtube.com/watch?v=LanternTst1"',
    );
    expect(await extractRecipe(video, "https://youtu.be/LanternTst1")).toMatchObject({
      found: true,
      canonicalUrl: "https://www.youtube.com/watch?v=LanternTst1",
    });
    // Another site's copy of the script isn't a YouTube video: its headings are read instead.
    const elsewhere = short.replaceAll(
      'href="https://www.youtube.com/shorts/LanternTst1"',
      'href="https://mirror.example.net/shorts/LanternTst1"',
    );
    expect(await extractRecipe(elsewhere, "https://mirror.example.net/shorts/LanternTst1")).toEqual(
      {
        found: false,
        title: "Sticky Sesame Tofu 🥢 #shorts",
      },
    );
    // YouTube's "confirm you're not a bot" page has player data without the video.
    const checked = short.replace(/"videoDetails":\{.*?\},"microformat"/su, '"microformat"');
    expect(await extractRecipe(checked, "https://www.youtube.com/shorts/LanternTst1")).toEqual({
      found: false,
      title: "Sticky Sesame Tofu 🥢 #shorts",
    });
  });

  it("AI-6: gives a YouTube video's title and whole description for reading with AI", async () => {
    const post = await captionPostOf(
      fixture("youtube-short.html"),
      "https://www.youtube.com/shorts/LanternTst1",
    );
    expect(post).toMatchObject({
      title: "Sticky Sesame Tofu",
      complete: true,
      postUrl: "https://www.youtube.com/shorts/LanternTst1",
    });
    expect(post?.caption).toMatch(/^👉 Subscribe for a new weeknight dinner every day!\n\n/u);
    expect(post?.caption).toMatch(/\n#tofu #dinner #shorts$/u);
  });
});
