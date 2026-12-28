// split-rules.test.ts: the rules for names that are two things: which split, into what, and which splits are sure.

import { describe, expect, it } from "vitest";
import { STARTER_AISLES } from "../lists/aisles";
import { parseIngredientLine } from "./ingredients";
import { commaList, joinParts, splitName } from "./split-rules";

describe("splitName", () => {
  it("splits two known things joined by and, surely", () => {
    expect(splitName("salt and pepper")).toEqual({
      parts: ["salt", "pepper"],
      joiner: "and",
      sure: true,
    });
  });

  // Describing words in front don't stop a part being known.
  it("knows a part by its thing once describing words in front are set aside", () => {
    expect(splitName("salt and freshly ground black pepper")).toEqual({
      parts: ["salt", "freshly ground black pepper"],
      joiner: "and",
      sure: true,
    });
    expect(splitName("kosher salt & black pepper")?.sure).toBe(true);
  });

  it("reads or and and/or as a choice", () => {
    expect(splitName("butter or margarine")).toEqual({
      parts: ["butter", "margarine"],
      joiner: "or",
      sure: true,
    });
    expect(splitName("paprika or smoked paprika")?.joiner).toBe("or");
    expect(splitName("butter and/or margarine")?.joiner).toBe("or");
  });

  it("fills in the word the parts share", () => {
    expect(splitName("chicken or vegetable stock")).toEqual({
      parts: ["chicken stock", "vegetable stock"],
      joiner: "or",
      sure: true,
    });
  });

  it("leaves a part that is a thing on its own unfilled", () => {
    expect(splitName("salt and black pepper")?.parts).toEqual(["salt", "black pepper"]);
  });

  it("proposes filling a lone word that is nothing on its own", () => {
    expect(splitName("red and green bell peppers")?.parts).toEqual([
      "red bell peppers",
      "green bell peppers",
    ]);
  });

  it("splits a list with commas before its joining word", () => {
    expect(splitName("salt, pepper, and paprika")).toEqual({
      parts: ["salt", "pepper", "paprika"],
      joiner: "and",
      sure: true,
    });
    expect(splitName("salt, pepper and paprika")?.parts).toEqual(["salt", "pepper", "paprika"]);
  });

  it("only proposes a split whose parts aren't all known", () => {
    expect(splitName("chicken and dumplings")).toEqual({
      parts: ["chicken", "dumplings"],
      joiner: "and",
      sure: false,
    });
  });

  it("counts the household's own products as known", () => {
    const known = (key: string) => key === "dumpling";
    expect(splitName("chicken and dumplings", known)?.sure).toBe(true);
  });

  it.each([
    "half and half",
    "Half & Half",
    "mac and cheese",
    "salt and vinegar chips",
    "sweet and sour sauce",
    "sour cream and onion dip",
    "cookies and cream ice cream",
  ])("never splits %s, a known single thing", (name) => {
    expect(splitName(name)).toBeNull();
  });

  it.each([
    "black pepper",
    "sandwich bread",
    "half-and-half",
    "salt and pepper or paprika",
    "and salt",
    "salt and",
    "salt, pepper",
    "a and b and c and d and e and f",
  ])("doesn't split %s", (name) => {
    expect(splitName(name)).toBeNull();
  });

  // The starter map gives new products their categories (LST-2); a phrase in it naming two things would be one product.
  it("finds no phrase in the starter map that splits", () => {
    const splits = [...STARTER_AISLES.keys()].filter((key) => splitName(key) !== null);
    expect(splits).toEqual([]);
  });
});

describe("commaList", () => {
  // #1368: the parser ends a name at its first comma, so a list was saved as its first thing with the rest as a note.
  it("reads a parsed line's note back into the comma list it ended", () => {
    const line = parseIngredientLine("salt, pepper, and paprika");
    expect(commaList(line.name, line.note)).toBe("salt, pepper, and paprika");
    expect(splitName(commaList(line.name, line.note) ?? "")).toEqual({
      parts: ["salt", "pepper", "paprika"],
      joiner: "and",
      sure: true,
    });
    expect(commaList("butter", "margarine, or oil")).toBe("butter, margarine, or oil");
    expect(commaList("salt", "pepper & paprika")).toBe("salt, pepper & paprika");
  });

  // "constructor" is a key every object inherits, which isn't a joining word.
  it.each([
    ["flour", "sifted"],
    ["salt and pepper", "to taste"],
    ["onion", null],
    ["", "salt and pepper"],
    ["water", "boiling, constructor"],
  ])("leaves %s with the note %s as a name and a note", (name, note) => {
    expect(commaList(name, note)).toBeNull();
  });

  // Every part must still be known, so a note saying how a thing is prepared never splits off.
  it("gives no sure split for a note of preparations", () => {
    const line = parseIngredientLine("2 onions, peeled and chopped");
    expect(splitName(commaList(line.name, line.note) ?? "")?.sure).toBe(false);
  });
});

describe("joinParts", () => {
  // #1368: Possibly two things joined each pair with the word, reading "salt and pepper and oregano".
  it("joins three parts as a list", () => {
    expect(joinParts(["salt", "pepper", "oregano"], "and", "en")).toBe("salt, pepper, and oregano");
    expect(joinParts(["butter", "margarine", "oil"], "or", "en")).toBe("butter, margarine, or oil");
  });

  it("joins two parts with the word alone", () => {
    expect(joinParts(["salt", "pepper"], "and", "en")).toBe("salt and pepper");
    expect(joinParts(["ghee", "butter"], "or", "en")).toBe("ghee or butter");
  });
});
