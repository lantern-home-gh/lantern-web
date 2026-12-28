// comment-view.test.ts: how a comment reads: when its text gives way to its cards, a card's words and picture, a link
// shortened in running text, and the time it was written.

import { Temporal, type LinkPreview } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  cardWords,
  commentCards,
  commentWhen,
  onlyCards,
  pictureShape,
  shortAddress,
} from "./comment-view";

const SCONCE = "https://www.schoolhouse.com/products/isaac-sconce";

const link = (extra: Partial<LinkPreview> = {}): LinkPreview => ({
  url: SCONCE,
  status: "ready",
  title: "Isaac Sconce",
  description: null,
  siteName: null,
  image: null,
  ...extra,
});

describe("onlyCards", () => {
  it("LST-13: a pasted link alone shows its card alone, and words keep their bubble", () => {
    expect(onlyCards(`${SCONCE}\n`, [link()])).toBe(true);
    expect(onlyCards(`This one? ${SCONCE}`, [link()])).toBe(false);
  });

  // Only the first links get a card, so the rest must stay readable in the text.
  it("LST-13: a comment with more links than cards keeps its text", () => {
    const links = [1, 2, 3, 4].map((n) => `https://example.com/${String(n)}`);
    const text = links.join(" ");
    expect(onlyCards(text, commentCards(text, undefined))).toBe(false);
  });
});

describe("cardWords", () => {
  it("LST-13: names a page by its title, and one that refused by its address", () => {
    expect(cardWords(link())).toEqual({
      title: "Isaac Sconce",
      description: null,
      site: "schoolhouse.com",
    });
    const refused = link({
      url: "https://www.homedepot.com/p/Hampton-Bay-Bronze-Floor-Lamp/312345678",
      status: "failed",
      title: null,
    });
    expect(cardWords(refused)).toMatchObject({
      title: "Hampton Bay Bronze Floor Lamp",
      site: "homedepot.com",
    });
    expect(cardWords(link({ url: "https://example.com/", title: null }))).toMatchObject({
      title: "example.com",
      site: null,
    });
  });

  // SECURITY: a page can call itself anything, so the name never stands without the host that really answers.
  it("LST-13: never shows a site's own name without its host", () => {
    expect(cardWords(link({ siteName: "Schoolhouse" })).site).toBe("schoolhouse.com");
    expect(cardWords(link({ url: "https://a.co/d/x1", siteName: "Amazon" })).site).toBe(
      "Amazon · a.co",
    );
  });
});

describe("pictureShape", () => {
  it.each([
    [{ width: 1200, height: 630 }, "wide"],
    [{ width: 800, height: 1200 }, "tall"],
    [{ width: 64, height: 64 }, "small"],
  ])("LST-13: draws %o as %s", (picture, shape) => {
    expect(pictureShape(picture)).toBe(shape);
  });
});

describe("shortAddress", () => {
  it("LST-13: leaves out the scheme and the query, and cuts a long path", () => {
    expect(shortAddress("https://www.example.com/")).toBe("example.com");
    expect(shortAddress("https://example.com/a?utm_source=x")).toBe("example.com/a");
    expect(shortAddress(`https://example.com/${"a".repeat(80)}`)).toHaveLength(40);
  });
});

describe("commentWhen", () => {
  const context = {
    today: Temporal.PlainDate.from("2031-03-02"),
    timeZone: "America/New_York",
    locale: "en-GB",
    hourCycle: "h24",
  } as const;

  // 03:30 UTC on 2 March is still the evening of 1 March in New York, so the household's day decides, not UTC's.
  it("LST-13: gives the time today, and the day too for another day or year", () => {
    const when = (at: string) => commentWhen(Temporal.Instant.from(at), context);
    expect(when("2031-03-02T15:05:00Z")).toBe("10:05");
    expect(when("2031-03-02T03:30:00Z")).toBe("1 Mar, 22:30");
    expect(when("2030-12-24T17:00:00Z")).toBe("24 Dec 2030, 12:00");
  });
});
