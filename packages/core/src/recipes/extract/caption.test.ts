// caption.test.ts: recipes read from captions by the shape of their lines, as TikTok's, Instagram's, Facebook's, and
// YouTube's creators write them, and a post's own title cleaned as a caption's is.

// Captions without headings (bullets, a framed section, numbered steps), with headings and inline lists, a caption
// joined onto one line, and the lines a parser could mistake: amounts that look like step numbers, a title starting
// "5-Minute" or "15 Minute", an amount-led title before an introduction, an introduction before the Ingredients
// heading, sentences that start with a heading's word, hashtags, a section without a colon under a heading, links, an
// emoji sentence, and a servings line after the steps. No network.

import { describe, expect, it } from "vitest";
import { captionRecipe, captionTitle } from "./caption";

describe("captionRecipe", () => {
  it("MEAL-3: reads a caption without headings by its bullets, framed section, and numbers", () => {
    const recipe = captionRecipe(
      [
        "🍲 Leek and Bean Stew 🍲",
        "- 2 leeks, sliced ",
        "- 1 tin butter beans",
        "- Thyme",
        "",
        "🥖 To serve 🥖",
        "- Crusty bread",
        "",
        "1. ﻿﻿Soften the leeks.",
        "2. Add the beans and thyme, simmer 20 minutes.",
        "",
        "#stew #fyp",
      ].join("\n"),
    );
    expect(recipe).toEqual({
      title: "Leek and Bean Stew",
      ingredientLines: [
        "2 leeks, sliced",
        "1 tin butter beans",
        "Thyme",
        "To serve:",
        "Crusty bread",
      ],
      ingredientCount: 4,
      steps: [
        { text: "Soften the leeks." },
        { text: "Add the beans and thyme, simmer 20 minutes." },
      ],
      servings: null,
      text: [
        "🍲 Leek and Bean Stew 🍲",
        "- 2 leeks, sliced",
        "- 1 tin butter beans",
        "- Thyme",
        "",
        "🥖 To serve 🥖",
        "- Crusty bread",
        "",
        "1. Soften the leeks.",
        "2. Add the beans and thyme, simmer 20 minutes.",
      ].join("\n"),
    });
  });

  it("MEAL-3: never takes an amount for a step number", () => {
    // "1 lb.", "2-4 cloves", "10-12 sheets", and "1.5 cups" are ingredients; only "1." and "2)" before words are steps.
    const recipe = captionRecipe(
      [
        "Lasagne",
        "1 lb. beef",
        "2-4 cloves garlic",
        "10-12 lasagne sheets",
        "1.5 cups ricotta",
        "1. Brown the beef.",
        "2) Layer it all up.",
      ].join("\n"),
    );
    expect(recipe.ingredientLines).toEqual([
      "1 lb. beef",
      "2-4 cloves garlic",
      "10-12 lasagne sheets",
      "1.5 cups ricotta",
    ]);
    expect(recipe.steps).toEqual([{ text: "Brown the beef." }, { text: "Layer it all up." }]);
  });

  it("MEAL-3: follows headings, with emoji bullets, keycap steps, a step section, and servings", () => {
    const recipe = captionRecipe(
      [
        "Pancakes 🥞",
        "Makes 8, the kids love them.",
        "Ingredients 👇",
        "🥚 2 eggs",
        "🥛 300ml milk",
        "Flour",
        "Method:",
        "1️⃣ Whisk everything.",
        "To cook:",
        "2️⃣ Fry in butter.",
      ].join("\n"),
    );
    expect(recipe.title).toBe("Pancakes");
    expect(recipe.ingredientLines).toEqual(["2 eggs", "300ml milk", "Flour"]);
    expect(recipe.steps).toEqual([
      { text: "Whisk everything." },
      { text: "Fry in butter.", section: "To cook" },
    ]);
    expect(recipe.servings).toBe(8);
  });

  it("MEAL-3: splits a heading's inline lists, and keeps numbered lines under Ingredients as ingredients", () => {
    expect(
      captionRecipe(
        "Ingredients: 2 eggs, 100g flour, pinch of salt\nSteps: 1. Mix it. 2. Rest it. 3. Fry it.",
      ),
    ).toMatchObject({
      title: null,
      ingredientLines: ["2 eggs", "100g flour", "pinch of salt"],
      steps: [{ text: "Mix it." }, { text: "Rest it." }, { text: "Fry it." }],
    });
    expect(
      captionRecipe("Ingredients:\n1. 2 eggs\n2. 100g flour\nMethod:\n1. Mix.").ingredientLines,
    ).toEqual(["2 eggs", "100g flour"]);
  });

  it("MEAL-3: breaks a caption joined onto one line before its bullets and step numbers", () => {
    // TikTok's flat `desc` joins the caption's lines with spaces.
    const recipe = captionRecipe(
      "🌮 Fish Tacos 🌮 - 2 white fish fillets - 8 tortillas - 1 lime 1. Grill the fish. 2. Fill the tortillas. #tacos",
    );
    expect(recipe).toMatchObject({
      title: "Fish Tacos",
      ingredientLines: ["2 white fish fillets", "8 tortillas", "1 lime"],
      steps: [{ text: "Grill the fish." }, { text: "Fill the tortillas." }],
    });
  });

  it("MEAL-3: reads no recipe from a caption without one, and keeps its words for the notes", () => {
    expect(captionRecipe("Steps to the best weekend ever ☀️ #sunday #fyp")).toEqual({
      title: "Steps to the best weekend ever",
      ingredientLines: [],
      ingredientCount: 0,
      steps: [],
      servings: null,
      text: "Steps to the best weekend ever ☀️",
    });
    expect(captionRecipe("#fyp #foryou").text).toBe("");
  });

  it("MEAL-3: takes a first line starting '5-Minute' for the title, not a step or an amount", () => {
    // Read as step 5 before #2009, every line after it a step.
    const recipe = captionRecipe(
      ["3-Ingredient Banana Pancakes 🍌", "- 1 banana", "- 2 eggs", "1. Mash and fry."].join("\n"),
    );
    expect(recipe).toMatchObject({
      title: "3-Ingredient Banana Pancakes",
      ingredientLines: ["1 banana", "2 eggs"],
      steps: [{ text: "Mash and fry." }],
    });
  });

  it("MEAL-3: takes a first line starting '15 Minute' or '3 Ingredient' for the title, with a space", () => {
    // #2017: an Instagram caption starting "15 Minute …" read its title as an ingredient, then its introduction and
    // every line after as steps, and imported as no recipe.
    const recipe = captionRecipe(
      [
        "15 Minute Lemon Caper Cod",
        "Our favourite weeknight fish, and it all happens in one pan. Save this one for a busy evening!",
        "•",
        "2 cod fillets",
        "1 tablespoon butter",
        "Salt, pepper",
        "2 tablespoons capers",
        "Season the cod and sear it 3 minutes a side. Add the butter and capers and spoon them over the fish.",
      ].join("\n"),
    );
    expect(recipe).toMatchObject({
      title: "15 Minute Lemon Caper Cod",
      ingredientLines: [
        "2 cod fillets",
        "1 tablespoon butter",
        "Salt, pepper",
        "2 tablespoons capers",
      ],
      ingredientCount: 4,
      steps: [
        {
          text: "Season the cod and sear it 3 minutes a side. Add the butter and capers and spoon them over the fish.",
        },
      ],
    });
    for (const first of [
      "3 Ingredient Peanut Cookies",
      "30 mins Chickpea Curry 🍛",
      "2 hour Slow Ragu",
    ]) {
      expect(captionRecipe([first, "1 cup oats", "2 eggs"].join("\n"))).toMatchObject({
        title: first.replace(" 🍛", ""),
        ingredientLines: ["1 cup oats", "2 eggs"],
      });
    }
  });

  it("MEAL-3: takes an amount-led first line before an introduction for the title, and keeps one before ingredients", () => {
    const titled = captionRecipe(
      [
        "10 Layer Lasagne",
        "This is the one we make every Sunday when the whole family comes over, and it never lasts long.",
        "500 g beef mince",
        "12 lasagne sheets",
      ].join("\n"),
    );
    expect(titled).toMatchObject({
      title: "10 Layer Lasagne",
      ingredientLines: ["500 g beef mince", "12 lasagne sheets"],
    });
    // "1 mint sprig" is no time: a caption starting with its ingredients keeps them.
    expect(captionRecipe(["1 mint sprig", "2 minced shallots", "Salt"].join("\n"))).toMatchObject({
      title: null,
      ingredientLines: ["1 mint sprig", "2 minced shallots", "Salt"],
    });
  });

  it("MEAL-3: skips the introduction before an Ingredients heading, even a sentence starting with a number", () => {
    const recipe = captionRecipe(
      [
        "Midweek Ramen 🍜",
        "",
        "Comment “RAMEN” and I’ll send you the card!",
        "",
        "10 minutes, one pan, and the creamiest noodles you'll make",
        "Recipe below:",
        "",
        "Ingredients:",
        "-1 pack ramen",
        "-1 egg yolk",
      ].join("\n"),
    );
    expect(recipe).toMatchObject({
      title: "Midweek Ramen",
      ingredientLines: ["1 pack ramen", "1 egg yolk"],
      ingredientCount: 2,
    });
  });

  it("MEAL-3: reads 'Procedure:' as the steps' heading, so its numbered lines aren't ingredients", () => {
    const recipe = captionRecipe(
      [
        "Beef stew",
        "Ingredients",
        "1 kg beef",
        "2 carrots",
        "Procedure:",
        "1. Brown the beef.",
        "2. Simmer.",
      ].join("\n"),
    );
    expect(recipe).toMatchObject({
      ingredientLines: ["1 kg beef", "2 carrots"],
      steps: [{ text: "Brown the beef." }, { text: "Simmer." }],
    });
  });

  it("MEAL-3: keeps a hashtag's word inside a sentence", () => {
    expect(captionRecipe("Spicy #vegan noodles\n- 200g noodles\n- 1 tbsp chilli oil").title).toBe(
      "Spicy vegan noodles",
    );
  });

  it("MEAL-3: reads a plain line between blank lines under a heading as a section when the items after it are bulleted", () => {
    // A YouTube description's "For Topping" was an ingredient before #2015.
    const recipe = captionRecipe(
      [
        "Ingredients",
        "",
        "• 1 lb ground pork",
        "• Avocado oil",
        "",
        "For Topping",
        "",
        "• Soy sauce",
        "• 2 tbsp chili crisp",
        "",
        "For the dip",
        "",
        "• 1 tbsp black vinegar",
      ].join("\n"),
    );
    expect(recipe.ingredientLines).toEqual([
      "1 lb ground pork",
      "Avocado oil",
      "For Topping:",
      "Soy sauce",
      "2 tbsp chili crisp",
      "For the dip:",
      "1 tbsp black vinegar",
    ]);
    expect(recipe.ingredientCount).toBe(5);
    // Before items marked by their amounts alone, such a line stays an ingredient of its own.
    expect(
      captionRecipe(["Ingredients", "", "2 eggs", "", "Salt", "", "1 cup milk"].join("\n"))
        .ingredientLines,
    ).toEqual(["2 eggs", "Salt", "1 cup milk"]);
  });

  it("MEAL-3: leaves out lines holding links, an emoji sentence before the ingredients, and a lone servings line", () => {
    const recipe = captionRecipe(
      [
        "Lemon Orzo",
        "",
        "📌 Full recipe is in the pinned comment.",
        "📹 Watch the video to see how simple it is!",
        "- 200g orzo",
        "- 1 lemon",
        "Cilantro: https://amzn.to/lantern",
        "1. Cook the orzo.",
        "2. Stir in the lemon.",
        "Full video: www.youtube.example/watch",
        "Serves 2",
      ].join("\n"),
    );
    expect(recipe).toMatchObject({
      title: "Lemon Orzo",
      ingredientLines: ["200g orzo", "1 lemon"],
      steps: [{ text: "Cook the orzo." }, { text: "Stir in the lemon." }],
      servings: 2,
    });
    // A caption of nothing but talk and links, as a brand's description often is, holds no ingredients.
    const links = captionRecipe(
      [
        "🍪✏️ Pencil Cookies!",
        "📹 Watch the video to see how simple and cute they are to make!",
        "",
        "Website: https://shop.example.com",
        "Instagram: http://instagram.example/shop",
      ].join("\n"),
    );
    expect(links).toMatchObject({ title: "Pencil Cookies!", ingredientCount: 0, steps: [] });
    // The notes keep the links, for the member to follow.
    expect(links.text).toContain("Website: https://shop.example.com");
  });
});

describe("captionTitle", () => {
  it("MEAL-3: drops a post title's emoji and hashtags, and gives null for one with nothing else", () => {
    expect(captionTitle("Blanket Dumplings 🥟")).toBe("Blanket Dumplings");
    expect(captionTitle("🔥 Easy Ramen 🔥 #shorts #recipe")).toBe("Easy Ramen");
    expect(captionTitle("Spicy #vegan noodles")).toBe("Spicy vegan noodles");
    expect(captionTitle("🥟 #shorts")).toBeNull();
  });
});
