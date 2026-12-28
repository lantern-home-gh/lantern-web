// comment-links.test.ts: finding links in what people paste, and reading a page's name from its address.

import { describe, expect, it } from "vitest";
import { addressTitle, commentLinks, commentParts } from "./comment-links";

describe("LST-13: commentParts", () => {
  it("finds a link and leaves the sentence around it alone", () => {
    const text = "I like this one (https://example.com/lamp?size=60). Thoughts?";
    expect(commentParts(text)).toEqual([
      { kind: "text", text: "I like this one (" },
      {
        kind: "link",
        text: "https://example.com/lamp?size=60",
        url: "https://example.com/lamp?size=60",
      },
      { kind: "text", text: "). Thoughts?" },
    ]);
    expect(
      commentParts(text)
        .map((part) => part.text)
        .join(""),
    ).toBe(text);
  });

  it("keeps brackets the address opened itself", () => {
    const url = "https://en.wikipedia.org/wiki/Sconce_(light_fixture)";
    expect(commentLinks(`${url}, for ideas`)).toEqual([url]);
  });

  it("reads www. as https, and links with nothing around them", () => {
    expect(commentParts("www.ikea.com/us/en/")).toEqual([
      { kind: "link", text: "www.ikea.com/us/en/", url: "https://www.ikea.com/us/en/" },
    ]);
  });

  // A link opens in someone's browser, so nothing but a plain web address may become one.
  it("makes no link of another scheme, an address carrying a login, or one that isn't a URL", () => {
    for (const text of [
      "javascript:alert(1)",
      "https://bank.example@evil.example/login",
      "https://",
      `https://example.com/${"a".repeat(2048)}`,
      "no links here",
    ]) {
      expect(commentLinks(text), text.slice(0, 40)).toEqual([]);
    }
  });

  it("previews the first three, each once", () => {
    const text = [1, 1, 2, 3, 4].map((n) => `https://example.com/${String(n)}`).join("\n");
    expect(commentLinks(text)).toEqual([
      "https://example.com/1",
      "https://example.com/2",
      "https://example.com/3",
    ]);
  });
});

describe("LST-13: addressTitle", () => {
  it("reads a product's name from a shop's address, without its codes", () => {
    for (const [url, title] of [
      [
        "https://www.homedepot.com/p/Hampton-Bay-71-in-Bronze-Floor-Lamp/312345678",
        "Hampton Bay 71 in Bronze Floor Lamp",
      ],
      [
        "https://www.wayfair.com/lighting/pdp/brayden-studio-60-led-arc-floor-lamp-w004512345.html",
        "Brayden studio 60 led arc floor lamp",
      ],
      ["https://www.amazon.com/Brightech-Arc-Lamp/dp/B07FZ8S74R?th=1", "Brightech Arc Lamp"],
      ["https://example.com/caf%C3%A9-table_round", "Café table round"],
    ] as const) {
      expect(addressTitle(url), url).toBe(title);
    }
  });

  it("says nothing when the address doesn't", () => {
    for (const url of [
      "https://a.co/d/6fXyZ12",
      "https://www.amazon.com/dp/B07FZ8S74R",
      "https://example.com/",
      "https://example.com/products/0190f3a0-0000-7000-8000-00000000c001",
      "https://example.com/%E0%A4%A",
      "nonsense",
    ]) {
      expect(addressTitle(url), url).toBeNull();
    }
  });
});
