// jsonld.test.ts: JSON-LD as sites write it: each repair (a byte-order mark, comment and CDATA wrappers, raw control
// characters, trailing commas, objects run together) without evaluating anything.

// Nodes found wherever schema.org nests them; `@id` references followed one level without looping; types in every
// spelling; and the page's own recipe chosen among several.

import { describe, expect, it } from "vitest";
import {
  chooseRecipe,
  collectNodes,
  hasType,
  parseJsonLd,
  referenceResolver,
  repairJson,
  type JsonNode,
} from "./jsonld";

describe("parseJsonLd", () => {
  it("parses JSON as written", () => {
    expect(parseJsonLd('{"@type":"Recipe"}')).toEqual({ "@type": "Recipe" });
  });

  it.each([
    ["a byte-order mark", `${String.fromCharCode(0xfeff)}{"a":1}`],
    ["an HTML comment", '<!--\n{"a":1}\n-->'],
    ["a commented CDATA section", '/*<![CDATA[*/{"a":1}/*]]>*/'],
    ["a line-commented CDATA section", '//<![CDATA[\n{"a":1}\n//]]>'],
    ["a bare CDATA section", '<![CDATA[{"a":1}]]>'],
  ])("removes %s", (_name, text) => {
    expect(parseJsonLd(text)).toEqual({ a: 1 });
  });

  it("escapes raw control characters inside strings", () => {
    expect(parseJsonLd('{"text":"one\ntwo\tthree\u0001"}')).toEqual({
      text: "one\ntwo\tthree\u0001",
    });
  });

  it("drops trailing commas, and leaves commas inside strings alone", () => {
    expect(parseJsonLd('{"list":["a, b",],"x":{"y":1,},}')).toEqual({
      list: ["a, b"],
      x: { y: 1 },
    });
  });

  it("makes objects run together an array", () => {
    expect(parseJsonLd('{"a":1}{"b":2}\n{"c":"}{"}')).toEqual([{ a: 1 }, { b: 2 }, { c: "}{" }]);
  });

  // Repairs are text edits and JSON.parse, never eval: script-like text stays text or fails.
  it("never runs what it reads, and gives up on what it can't repair", () => {
    expect(parseJsonLd('{"a": (() => 1)()}')).toBeUndefined();
    expect(parseJsonLd('{"@type": "Recipe", "name": ')).toBeUndefined();
  });

  it("repairs a large block in linear time", () => {
    const big = `{"list":[${Array.from({ length: 50_000 }, (_, n) => `{"n":${String(n)},}`).join(",")},]}`;
    const started = performance.now();
    expect(repairJson(big).length).toBeLessThan(big.length);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("collectNodes", () => {
  it("finds nodes in @graph, mainEntity, mainEntityOfPage, itemListElement, hasPart, and list items", () => {
    const nodes = collectNodes([
      {
        "@graph": [
          { "@type": "WebPage", mainEntity: { "@type": "Recipe", name: "a" } },
          {
            "@type": "ItemList",
            itemListElement: [{ "@type": "ListItem", item: { "@type": "Recipe", name: "b" } }],
          },
          { "@type": "Article", hasPart: [{ "@type": "Recipe", name: "c" }] },
          { "@type": "Recipe", name: "d", mainEntityOfPage: { "@type": "WebPage" } },
        ],
      },
      [{ "@type": "Recipe", name: "e" }],
    ]);
    expect(nodes.filter((node) => hasType(node, "Recipe")).map((node) => node.name)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });

  it("visits a node once, even when it contains itself", () => {
    const node: Record<string, unknown> = { "@type": "Recipe" };
    node.mainEntity = node;
    expect(collectNodes([node])).toHaveLength(1);
  });
});

describe("hasType", () => {
  it.each([
    "Recipe",
    "recipe",
    "schema:Recipe",
    "http://schema.org/Recipe",
    "https://schema.org/Recipe",
    ["Recipe", "NewsArticle"],
    ["NewsArticle", "schema:recipe"],
  ])("finds Recipe in %j", (type) => {
    expect(hasType({ "@type": type }, "Recipe")).toBe(true);
  });

  it("doesn't match other types or no type", () => {
    expect(hasType({ "@type": "RecipeCollection" }, "Recipe")).toBe(false);
    expect(hasType({}, "Recipe")).toBe(false);
  });
});

describe("referenceResolver", () => {
  it("follows a reference one level, prefers the fullest node, and can't loop", () => {
    const image = {
      "@id": "#image",
      "@type": "ImageObject",
      url: "https://x.example/a.jpg",
      width: 10,
    };
    const loop = { "@id": "#loop", next: { "@id": "#loop" } };
    const deref = referenceResolver([{ "@id": "#image" }, image, loop]);
    expect(deref({ "@id": "#image" })).toBe(image);
    expect(deref({ "@id": "#image", "@type": "ImageObject" })).toBe(image);
    expect(deref(loop.next)).toBe(loop);
    expect(deref({ "@id": "#unknown" })).toEqual({ "@id": "#unknown" });
    // A node with its own properties isn't a reference.
    const own = { "@id": "#image", url: "https://x.example/b.jpg" };
    expect(deref(own)).toBe(own);
  });
});

describe("chooseRecipe", () => {
  const deref = referenceResolver([]);
  const teaser: JsonNode = { "@type": "Recipe", name: "teaser" };
  const first: JsonNode = { "@type": "Recipe", name: "first", recipeIngredient: ["x"] };
  const own: JsonNode = {
    "@type": "Recipe",
    name: "own",
    "@id": "https://Site.example/page/#recipe",
    recipeIngredient: ["y"],
  };

  it("prefers the page's own recipe, whatever the scheme, fragment, or trailing slash", () => {
    expect(chooseRecipe([teaser, first, own], ["http://site.example/page"], deref).name).toBe(
      "own",
    );
    const byPage: JsonNode = {
      "@type": "Recipe",
      name: "page",
      mainEntityOfPage: { "@id": "https://site.example/p" },
    };
    expect(chooseRecipe([first, byPage], ["https://site.example/p/"], deref).name).toBe("page");
  });

  it("falls back to the first with ingredients, then the first", () => {
    expect(chooseRecipe([teaser, first, own], ["https://elsewhere.example/"], deref).name).toBe(
      "first",
    );
    expect(chooseRecipe([teaser], [], deref).name).toBe("teaser");
  });
});
