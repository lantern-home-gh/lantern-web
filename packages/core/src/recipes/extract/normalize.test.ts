// normalize.test.ts: a recipe's values cleaned: text with entities, tags, and double encoding; durations in the
// spellings sites use; yields; images resolved and ordered; every instruction shape; and the recipe box's limits.

import { beforeAll, describe, expect, it } from "vitest";
import { loadParse5, type Parse5 } from "./html";
import { referenceResolver } from "./jsonld";
import {
  LIMITS,
  cleanText,
  imageUrls,
  ingredientLines,
  instructionSteps,
  parseMinutes,
  parseYield,
  recipeTags,
} from "./normalize";

let parse5: Parse5;
const deref = referenceResolver([]);

beforeAll(async () => {
  parse5 = await loadParse5();
});

describe("cleanText", () => {
  it("decodes every entity, twice when encoded twice, strips tags with line breaks, and normalizes to NFC", () => {
    expect(cleanText(parse5, "1 &frac12; cups &amp; a&nbsp;pinch &#8211; &eacute;")).toBe(
      "1 ½ cups & a pinch – é",
    );
    expect(cleanText(parse5, "Mac &amp;amp; cheese")).toBe("Mac & cheese");
    expect(cleanText(parse5, "&lt;b&gt;Bold&lt;/b&gt; move")).toBe("Bold move");
    expect(cleanText(parse5, "<p>One</p><p>Two<br>Three</p>")).toBe("One\nTwo\nThree");
    // "e" and a combining grave accent become one "è".
    expect(cleanText(parse5, `Cre${String.fromCharCode(0x300)}me`)).toBe(
      `Cr${String.fromCharCode(0xe8)}me`,
    );
    expect(cleanText(parse5, "  spaced \t out  ")).toBe("spaced out");
    expect(cleanText(parse5, 4)).toBe("4");
    expect(cleanText(parse5, null)).toBe("");
  });

  it("keeps text that only looks like markup", () => {
    expect(cleanText(parse5, "Bake at < 200°C, I <3 it")).toBe("Bake at < 200°C, I <3 it");
  });
});

describe("parseMinutes", () => {
  it.each([
    ["PT1H30M", 90],
    ["pt20m", 20],
    ["PT1.5H", 90],
    ["P0DT1H20M", 80],
    ["PT 30M", 30],
    ["P1W", 7 * 24 * 60],
    ["P1DT2H", 26 * 60],
    ["PT90S", 2],
    ["1 hour 30 mins", 90],
    ["PT1H30", 60],
  ])("reads %s as %i minutes", (text, minutes) => {
    expect(parseMinutes(text)).toBe(minutes);
  });

  it.each(["PT", "PT0M", "-PT5M", "P8D", "P1Y", "", "soon", null, 30])(
    "reads %j as none",
    (value) => {
      expect(parseMinutes(value)).toBeNull();
    },
  );
});

describe("parseYield", () => {
  it.each([
    [4, { servings: 4, yieldText: null }],
    ["4", { servings: 4, yieldText: null }],
    ["Serves 4-6", { servings: 4, yieldText: "Serves 4-6" }],
    [["4", "4 servings"], { servings: 4, yieldText: "4 servings" }],
    ["Makes 24 cookies", { servings: 24, yieldText: "Makes 24 cookies" }],
    ["1 loaf", { servings: 1, yieldText: "1 loaf" }],
    ["500 ml", { servings: null, yieldText: "500 ml" }],
    [
      { "@type": "QuantitativeValue", value: 6, unitText: "bowls" },
      { servings: 6, yieldText: "6 bowls" },
    ],
    [null, { servings: null, yieldText: null }],
  ])("reads %j", (value, expected) => {
    expect(parseYield(parse5, value)).toEqual(expected);
  });
});

describe("imageUrls", () => {
  const base = "https://site.example/recipes/soup";

  it("reads strings, arrays, ImageObjects, and references, largest known first, then the fallbacks", () => {
    const resolve = referenceResolver([
      { "@id": "#big", url: "/big.jpg", width: "2000", height: { value: 1000 } },
    ]);
    expect(
      imageUrls(
        [
          "/plain.jpg",
          {
            "@type": "ImageObject",
            contentUrl: ["/content.jpg"],
            url: "/ignored.jpg",
            width: 800,
            height: 600,
          },
          { "@id": "#big" },
          "/photo-300x200.jpg",
        ],
        ["/thumb.jpg", "/plain.jpg", null],
        base,
        resolve,
      ),
    ).toEqual([
      "https://site.example/big.jpg",
      "https://site.example/content.jpg",
      "https://site.example/photo-300x200.jpg",
      "https://site.example/plain.jpg",
      "https://site.example/thumb.jpg",
    ]);
  });

  it("resolves relative and protocol-relative addresses, and keeps only http(s)", () => {
    expect(
      imageUrls(
        [
          "img/a.jpg",
          "//cdn.example/b.jpg",
          "data:image/png;base64,AA==",
          "javascript:alert(1)",
          "ftp://x.example/c.jpg",
          "",
        ],
        [],
        "https://site.example/dir/",
        deref,
      ),
    ).toEqual(["https://site.example/dir/img/a.jpg", "https://cdn.example/b.jpg"]);
  });

  it("keeps at most ten", () => {
    const many = Array.from({ length: 15 }, (_, n) => `/${String(n)}.jpg`);
    expect(imageUrls(many, [], base, deref)).toHaveLength(LIMITS.images);
  });
});

describe("instructionSteps", () => {
  it("splits text into steps and strips numbering, but not numbers that are part of a step", () => {
    expect(
      instructionSteps(
        parse5,
        "1. Heat the oven.\n2) Mix.\nStep 3: Bake.\n350°F is hot.\n1.5 hours to cool.",
        deref,
      ),
    ).toEqual([
      { text: "Heat the oven." },
      { text: "Mix." },
      { text: "Bake." },
      { text: "350°F is hot." },
      { text: "1.5 hours to cool." },
    ]);
  });

  it("reads HowToStep text as one step, else its name or its directions and tips", () => {
    expect(
      instructionSteps(
        parse5,
        [
          { "@type": "HowToStep", text: "<p>One<br>line</p>", name: "ignored" },
          { "@type": "HowToStep", name: "Named" },
          {
            "@type": "HowToStep",
            itemListElement: [
              { "@type": "HowToDirection", text: "Direction." },
              { "@type": "HowToTip", text: "Tip." },
            ],
          },
        ],
        deref,
      ),
    ).toEqual([{ text: "One line" }, { text: "Named" }, { text: "Direction." }, { text: "Tip." }]);
  });

  it("names steps by their HowToSection, with strings inside a section and an ItemList of ListItems", () => {
    expect(
      instructionSteps(
        parse5,
        {
          "@type": "ItemList",
          itemListElement: [
            {
              "@type": "HowToSection",
              name: "Sauce",
              itemListElement: ["Melt butter.", { "@type": "HowToStep", text: "Whisk." }],
            },
            { "@type": "ListItem", item: { "@type": "HowToStep", text: "Serve." } },
          ],
        },
        deref,
      ),
    ).toEqual([
      { text: "Melt butter.", section: "Sauce" },
      { text: "Whisk.", section: "Sauce" },
      { text: "Serve." },
    ]);
  });

  it("keeps at most 200 steps of 5,000 characters", () => {
    const steps = instructionSteps(
      parse5,
      Array.from({ length: 250 }, () => "x".repeat(6000)),
      deref,
    );
    expect(steps).toHaveLength(LIMITS.steps);
    expect(steps[0]?.text).toHaveLength(LIMITS.stepLength);
  });
});

describe("ingredientLines", () => {
  it("reads a list or one text of lines, at most 200 of 500 characters", () => {
    expect(ingredientLines(parse5, "2 eggs<br>1 cup flour")).toEqual(["2 eggs", "1 cup flour"]);
    expect(
      ingredientLines(parse5, ["2 eggs", "", { "@type": "PropertyValue", name: "salt" }]),
    ).toEqual(["2 eggs", "salt"]);
    const lines = ingredientLines(
      parse5,
      Array.from({ length: 250 }, () => "y".repeat(600)),
    );
    expect(lines).toHaveLength(LIMITS.ingredientLines);
    expect(lines[0]).toHaveLength(LIMITS.ingredientLength);
  });
});

describe("recipeTags", () => {
  it("takes the category, cuisine, and keywords in order, once each, at most 8, dropping sentences", () => {
    expect(
      recipeTags(parse5, [
        ["Dinner"],
        "Italian",
        "pasta, Dinner, quick, a keyword far too long to be any kind of tag, easy, cheap, family, weeknight, spare",
      ]),
    ).toEqual(["Dinner", "Italian", "pasta", "quick", "easy", "cheap", "family", "weeknight"]);
  });
});
