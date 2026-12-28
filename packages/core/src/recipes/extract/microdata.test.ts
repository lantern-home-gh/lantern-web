// microdata.test.ts: recipes in microdata, by the WHATWG rules.

// A nested item's properties stay its own, itemref adds properties from elsewhere without looping, each element type
// gives its own value, lazy images give their best address, legacy names map to schema.org's, and JSON-LD wins on a
// page that has both.

import { beforeAll, describe, expect, it } from "vitest";
import { extractRecipe } from "./extract";
import { loadParse5, type Parse5 } from "./html";
import { microdataRecipes } from "./microdata";

let parse5: Parse5;

beforeAll(async () => {
  parse5 = await loadParse5();
});

const recipes = (body: string) =>
  microdataRecipes(parse5, parse5.parse(`<!doctype html><body>${body}</body>`));

describe("microdataRecipes", () => {
  it("keeps a nested item's properties its own", () => {
    const [recipe] = recipes(`<div itemscope itemtype="https://schema.org/Recipe">
      <div itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">Sam</span></div>
      <h1 itemprop="name">Soup</h1></div>`);
    expect(recipe?.name).toBe("Soup");
    expect(recipe?.author).toEqual({ "@type": ["Person"], name: "Sam" });
  });

  it("follows itemref to properties elsewhere, once, even when references loop", () => {
    const [recipe] =
      recipes(`<div id="r" itemscope itemtype="http://schema.org/Recipe" itemref="tags r tags">
      <span itemprop="name">Soup</span></div>
      <p id="tags"><span itemprop="keywords">warming</span></p>`);
    expect(recipe).toMatchObject({ name: "Soup", keywords: "warming" });
  });

  it("reads each element type's value", () => {
    const [recipe] = recipes(`<div itemscope itemtype="https://schema.org/Recipe">
      <a itemprop="url" href="/soup">link</a>
      <object itemprop="video" data="/soup.mp4"></object>
      <data itemprop="recipeYield" value="6">six</data>
      <meter itemprop="ratingValue" value="4.5">good</meter>
      <time itemprop="totalTime">PT1H</time>
      <meta itemprop="prepTime" content="PT10M">
      <span itemprop="recipeCategory">Lunch &amp; dinner</span></div>`);
    expect(recipe).toMatchObject({
      url: "/soup",
      video: "/soup.mp4",
      recipeYield: "6",
      ratingValue: "4.5",
      totalTime: "PT1H",
      prepTime: "PT10M",
      recipeCategory: "Lunch &amp; dinner",
    });
  });

  it("gives a lazy image's largest srcset candidate first, and leaves out a data: placeholder", () => {
    const [recipe] = recipes(`<div itemscope itemtype="https://schema.org/Recipe">
      <img itemprop="image" src="data:image/gif;base64,AA==" srcset="/a-1x.jpg 1x, /a-2x.jpg 2x" data-src="/a.jpg"></div>`);
    expect(recipe?.image).toEqual(["/a-2x.jpg", "/a.jpg"]);
  });

  it("maps legacy names, and finds only recipes", () => {
    const found =
      recipes(`<div itemscope itemtype="https://schema.org/Person"><span itemprop="name">Not a recipe</span></div>
      <div itemscope itemtype="http://data-vocabulary.org/Recipe"><span itemprop="ingredients">1 egg</span>
      <img itemprop="photo" src="/egg.jpg"><span itemprop="yield">1</span><p itemprop="instructions">Boil.</p></div>`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      recipeIngredient: "1 egg",
      // One value is unwrapped, as JSON-LD would write it.
      image: "/egg.jpg",
      recipeYield: "1",
    });
  });
});

describe("extractRecipe with both formats", () => {
  it("MEAL-3: prefers JSON-LD when a page has both", async () => {
    const html = `<!doctype html><head><script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Recipe","name":"From JSON-LD","recipeIngredient":["1 egg"]}
      </script></head><body><div itemscope itemtype="https://schema.org/Recipe"><h1 itemprop="name">From microdata</h1></div></body>`;
    expect(await extractRecipe(html, "https://site.example/egg")).toMatchObject({
      found: true,
      title: "From JSON-LD",
    });
  });
});
