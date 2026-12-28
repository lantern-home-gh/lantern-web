// html.test.ts: the parse5 helpers recipe import reads pages with: HTML fragments as text, with every entity decoded
// and line breaks where a browser breaks lines; elements in document order however deep the page nests.

import { beforeAll, describe, expect, it } from "vitest";
import { elementsOf, htmlToText, loadParse5, textOf, type Parse5 } from "./html";

let parse5: Parse5;

beforeAll(async () => {
  parse5 = await loadParse5();
});

describe("htmlToText", () => {
  it("decodes named and numeric entities, which the feed code's six-entity table can't", () => {
    expect(htmlToText(parse5, "1 &frac12; cups &amp; caf&eacute; &#8217; &#x2013;")).toBe(
      "1 ½ cups & café ’ –",
    );
  });

  it("breaks lines at <br> and blocks, and drops scripts and styles", () => {
    expect(
      htmlToText(
        parse5,
        "<p>One</p><ul><li>Two</li><li>Three<br>Four</li></ul><script>x()</script><style>p{}</style>",
      ),
    ).toBe("\nOne\n\n\nTwo\n\nThree\nFour\n\n");
  });

  it("returns plain text as it is, and keeps a lone < that starts no tag", () => {
    expect(htmlToText(parse5, "No markup here")).toBe("No markup here");
    expect(htmlToText(parse5, "Bake at < 200°C")).toBe("Bake at < 200°C");
  });
});

describe("elementsOf", () => {
  it("visits elements in document order, skipping a template's content", () => {
    const document = parse5.parse(
      "<html><head><title>T</title></head><body><p>a</p><template><i>x</i></template><b>b</b></body></html>",
    );
    expect([...elementsOf(document)].map((element) => element.tagName)).toEqual([
      "html",
      "head",
      "title",
      "body",
      "p",
      "template",
      "b",
    ]);
  });

  // A recursive walk would overflow the stack on a page nested this deep.
  it("walks a page nested 20,000 elements deep", () => {
    const deep = `${"<div>".repeat(20_000)}x${"</div>".repeat(20_000)}`;
    const document = parse5.parse(deep);
    let count = 0;
    for (const element of elementsOf(document)) if (element.tagName === "div") count += 1;
    expect(count).toBeGreaterThan(0);
  });
});

describe("textOf", () => {
  it("reads a script's source as written", () => {
    const document = parse5.parse(
      '<script type="application/ld+json">{"a":"</div>&amp;"}</script>',
    );
    const script = [...elementsOf(document)].find((element) => element.tagName === "script");
    expect(script === undefined ? null : textOf(script)).toBe('{"a":"</div>&amp;"}');
  });
});
