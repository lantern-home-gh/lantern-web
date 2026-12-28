// duplicate-rules.test.ts: Lantern's own duplicate rules: the narrow sure pairs, the close ones an adult looks at, and
// the pairs that look alike but must never be merged or flagged, since a merge can't be undone.

import { describe, expect, it } from "vitest";
import { duplicateKey, duplicateWords, editDistance, ruleVerdict } from "./duplicate-rules";

describe("duplicateWords and duplicateKey", () => {
  it("LST-11: makes every word singular and replaces regional spellings, longest phrase first", () => {
    expect(duplicateWords("Eggs whites")).toEqual(["egg", "white"]);
    expect(duplicateWords("Chilli flakes")).toEqual(["chili", "flake"]);
    expect(duplicateWords("Garbanzo beans")).toEqual(["chickpea"]);
    expect(duplicateWords("bicarbonate of soda")).toEqual(["baking", "soda"]);
    expect(duplicateWords("Confectioners' sugar")).toEqual(["powdered", "sugar"]);
  });

  it("LST-11: replaces a phrase right after one it replaced", () => {
    // They share a space, which a single replaceAll would consume.
    expect(duplicateWords("courgette aubergine")).toEqual(["zucchini", "eggplant"]);
  });

  it("LST-11: drops spaces and hyphens, so a joined word keys as its parts", () => {
    expect(duplicateKey("All-purpose flour")).toBe(duplicateKey("all purpose flours"));
    expect(duplicateKey("plain flour")).toBe(duplicateKey("all purpose flour"));
    expect(duplicateKey("Pine nuts")).toBe(duplicateKey("pinenut"));
    expect(duplicateKey("!!")).toBe("");
  });

  it("LST-11: never maps a spelling to words another entry would map again", () => {
    // A replacement holding another entry's phrase would loop or chain; each lands on its own words.
    expect(duplicateWords("bicarb")).toEqual(["baking", "soda"]);
    expect(duplicateWords("scallion")).toEqual(["green", "onion"]);
  });
});

describe("editDistance", () => {
  it.each([
    ["parmesan", "parmesan", 0],
    ["parmesean", "parmesan", 1],
    ["rice", "dice", 1],
    ["", "abc", 3],
  ])("%j to %j is %d", (a, b, expected) => {
    expect(editDistance(a, b)).toBe(expected);
  });
});

describe("ruleVerdict", () => {
  it.each([
    ["egg whites", "eggs whites"],
    ["All-purpose flour", "all purpose flour"],
    ["Plain flour", "All-purpose flour"],
    ["Chilli flakes", "chili flakes"],
    ["Courgettes", "zucchini"],
    ["Spring onions", "Scallions"],
    ["Greek yoghurt", "greek yogurt"],
    ["Icing sugar", "powdered sugar"],
    ["Jalapeños", "jalapeno"],
  ])("LST-11: %j and %j are the same", (a, b) => {
    expect(ruleVerdict(a, b)).toBe("same");
  });

  it.each([
    ["fresh basil", "basil"],
    ["Parmesan", "Parmesan cheese"],
    ["extra virgin olive oil", "olive oil"],
    ["parmesean", "parmesan"],
    ["unsalted butter", "butter"],
  ])("LST-11: %j and %j are close", (a, b) => {
    expect(ruleVerdict(a, b)).toBe("close");
  });

  it.each([
    // Word order changes the thing.
    ["chocolate milk", "milk chocolate"],
    // A describing word that makes it another thing to buy.
    ["sweet potato", "potato"],
    ["dried basil", "basil"],
    ["garlic powder", "garlic"],
    // Names left off the list, which mean different things in different places.
    ["cornflour", "cornstarch"],
    ["coriander", "cilantro"],
    ["prawns", "shrimp"],
    // Short words a letter apart, and numbers that differ.
    ["rice", "dice"],
    ["peas", "pears"],
    ["1% milk", "2% milk"],
    // Only describing words on one side.
    ["fresh", "fresh basil"],
    ["milk", "bread"],
    ["", "milk"],
  ])("LST-11: %j and %j are neither", (a, b) => {
    expect(ruleVerdict(a, b)).toBeNull();
  });

  it("LST-11: names that mean different things in different places are never merged, at most flagged", () => {
    // Chile powder is ground chiles; chili powder is often a blend. A letter apart, so an adult may look.
    expect(ruleVerdict("chili powder", "chile powder")).toBe("close");
  });

  it("LST-11: a pair a letter apart is close, never same, however long the words", () => {
    expect(ruleVerdict("chives", "chiles")).toBe("close");
    expect(ruleVerdict("mozzarella", "mozarella")).toBe("close");
  });
});
