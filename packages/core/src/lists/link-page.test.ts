// link-page.test.ts: what a link's preview takes from a page: sharing tags first, then what shops without them give.

import { describe, expect, it } from "vitest";
import { readLinkPage } from "./link-page";

/**
 * Reads a page with some head and body.
 *
 * @param head - The head's HTML.
 * @param url - The page's address.
 * @param body - The body's HTML.
 * @returns What it says of itself.
 */
const read = (head: string, url: string, body = "") =>
  readLinkPage(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`, url);

describe("LST-13: readLinkPage", () => {
  it("reads the sharing tags, with the picture's address made absolute", async () => {
    expect(
      await read(
        `<title>Shop</title>
         <meta property="og:site_name" content="Schoolhouse">
         <meta property="og:title" content="Isaac  Sconce &amp; Shade - Schoolhouse">
         <meta property="og:description" content=" A brass
           wall light. ">
         <meta property="og:image" content="/cdn/sconce.jpg">
         <meta name="twitter:image" content="//img.example/sconce.jpg">`,
        "https://www.schoolhouse.com/products/isaac",
      ),
    ).toEqual({
      title: "Isaac Sconce & Shade",
      description: "A brass wall light.",
      siteName: "Schoolhouse",
      imageUrls: ["https://www.schoolhouse.com/cdn/sconce.jpg", "https://img.example/sconce.jpg"],
    });
  });

  // Amazon answers with no sharing tags at all; its description names the department, not the product.
  it("reads an Amazon product from its title and its main picture", async () => {
    expect(
      await read(
        `<title>Amazon.com: Brightech Sparq Arc Lamp : Tools &amp; Home</title>
         <meta name="description" content="Online Shopping for Lamps from a great selection">`,
        "https://www.amazon.com/dp/B07FZ8S74R",
        `<img id="landingImage" src="https://m.example/small.jpg" data-old-hires="https://m.example/large.jpg">`,
      ),
    ).toEqual({
      title: "Brightech Sparq Arc Lamp : Tools & Home",
      description: null,
      siteName: null,
      imageUrls: ["https://m.example/large.jpg"],
    });
  });

  it("reads a schema.org product's pictures, however they're written", async () => {
    for (const image of [
      `"https://a.example/1.jpg"`,
      `["https://a.example/1.jpg"]`,
      `{"@type":"ImageObject","contentUrl":"https://a.example/1.jpg"}`,
    ]) {
      const page = await read(
        `<title>Arc lamp | West Elm</title>
         <script type="application/ld+json">{ broken</script>
         <script type="application/ld+json">{"@graph":[{"@type":"Organization","image":"https://a.example/logo.png"},{"@type":["Product"],"image":${image}}]}</script>`,
        "https://www.westelm.com/products/arc-lamp",
      );
      expect(page.title).toBe("Arc lamp");
      expect(page.imageUrls).toEqual(["https://a.example/1.jpg"]);
    }
  });

  it("keeps a title that is only the site's name, and cuts a long one", async () => {
    expect((await read("<title>Lamps Plus</title>", "https://www.lampsplus.com/")).title).toBe(
      "Lamps Plus",
    );
    const { title } = await read(`<title>${"lamp ".repeat(100)}</title>`, "https://a.example/");
    expect(title).toHaveLength(300);
    expect(title?.endsWith("…")).toBe(true);
  });

  it("takes no picture that isn't on the web, and says nothing for a page that doesn't", async () => {
    expect(
      await read(
        `<meta property="og:image" content="data:image/png;base64,AAAA">`,
        "https://a.example/",
      ),
    ).toEqual({ title: null, description: null, siteName: null, imageUrls: [] });
  });
});
