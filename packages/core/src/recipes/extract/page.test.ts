// page.test.ts: what a recipe page says about itself: its JSON-LD scripts wherever they are, and not other JSON; the
// first title, base, canonical link, and Open Graph and Twitter card values, each in its several spellings.

// An SVG's <title> left out.

import { beforeAll, describe, expect, it } from "vitest";
import { loadParse5, type Parse5 } from "./html";
import { readPage } from "./page";

let parse5: Parse5;

beforeAll(async () => {
  parse5 = await loadParse5();
});

describe("readPage", () => {
  it("collects JSON-LD from the head and body, whatever the type's case and parameters", () => {
    const page = readPage(
      parse5,
      `<head><script type="application/ld+json">{"a":1}</script></head>
       <body><script type="Application/LD+JSON; charset=utf-8">{"b":2}</script>
       <script id="__NEXT_DATA__" type="application/json">{"c":3}</script><script>var d = 4;</script></body>`,
    );
    expect(page.jsonLd).toEqual(['{"a":1}', '{"b":2}']);
  });

  it("reads the first of each fact, in each spelling, and not an SVG's title", () => {
    const page = readPage(
      parse5,
      `<head>
        <title>  Soup
          | Site </title><title>Second</title>
        <base href="https://cdn.example/"><base href="https://other.example/">
        <link rel="alternate canonical" href="https://site.example/soup"><link rel="canonical" href="https://site.example/x">
        <meta property="og:title" content="Soup!">
        <meta property="og:image:secure_url" content="https://site.example/og.jpg">
        <meta property="og:image" content="https://site.example/og2.jpg">
        <meta property="twitter:title" content="Soup (Twitter)">
        <meta name="twitter:image:src" content="https://site.example/tw.jpg">
      </head><body><svg><title>Icon</title></svg></body>`,
    );
    expect(page).toMatchObject({
      title: "Soup | Site",
      baseHref: "https://cdn.example/",
      canonicalHref: "https://site.example/soup",
      ogTitle: "Soup!",
      ogImage: "https://site.example/og.jpg",
      twitterTitle: "Soup (Twitter)",
      twitterImage: "https://site.example/tw.jpg",
    });
    expect(readPage(parse5, "<body><svg><title>Icon</title></svg></body>").title).toBeNull();
  });

  it("answers nulls for a page without them", () => {
    expect(readPage(parse5, "<p>hello")).toMatchObject({
      jsonLd: [],
      title: null,
      baseHref: null,
      canonicalHref: null,
      ogTitle: null,
      ogImage: null,
      twitterTitle: null,
      twitterImage: null,
    });
  });
});
