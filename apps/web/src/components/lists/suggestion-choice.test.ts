// suggestion-choice.test.ts: the quick-add field's arrow keys moving through the suggestions, wrapping at either end,
// Enter picking the one chosen or adding the line as typed, and Escape clearing the choice.

import { describe, expect, it } from "vitest";
import { optionId, stepChoice, suggestionKey } from "./suggestion-choice";

const keys = ["back-milk", "product-oat", "product-mint"];

describe("stepChoice", () => {
  // The bug this guards against (#1394): the strip couldn't be reached from the keyboard at all.
  it("chooses the first suggestion with ArrowDown from the field", () => {
    expect(stepChoice(keys, null, "ArrowDown")).toEqual({
      active: "back-milk",
      pick: null,
      handled: true,
    });
  });

  it("moves down one, and wraps from the last to the first", () => {
    expect(stepChoice(keys, "back-milk", "ArrowDown").active).toBe("product-oat");
    expect(stepChoice(keys, "product-mint", "ArrowDown").active).toBe("back-milk");
  });

  it("chooses the last with ArrowUp from the field, and wraps from the first to the last", () => {
    expect(stepChoice(keys, null, "ArrowUp").active).toBe("product-mint");
    expect(stepChoice(keys, "back-milk", "ArrowUp").active).toBe("product-mint");
    expect(stepChoice(keys, "product-mint", "ArrowUp").active).toBe("product-oat");
  });

  it("picks the suggestion chosen with Enter and clears the choice", () => {
    expect(stepChoice(keys, "product-oat", "Enter")).toEqual({
      active: null,
      pick: "product-oat",
      handled: true,
    });
  });

  it("leaves Enter to the field with nothing chosen, so the line is added as typed", () => {
    expect(stepChoice(keys, null, "Enter")).toEqual({ active: null, pick: null, handled: false });
  });

  it("clears the choice with Escape, and leaves Escape alone with nothing chosen", () => {
    expect(stepChoice(keys, "back-milk", "Escape")).toEqual({
      active: null,
      pick: null,
      handled: true,
    });
    expect(stepChoice(keys, null, "Escape").handled).toBe(false);
  });

  // Typing more changes the suggestions: a choice that has gone must never be picked by Enter.
  it("counts a choice no longer suggested as none", () => {
    expect(stepChoice(keys, "back-eggs", "Enter")).toEqual({
      active: null,
      pick: null,
      handled: false,
    });
    expect(stepChoice(keys, "back-eggs", "ArrowDown").active).toBe("back-milk");
  });

  it("handles no key while nothing is suggested", () => {
    expect(stepChoice([], null, "ArrowDown")).toEqual({ active: null, pick: null, handled: false });
    expect(stepChoice([], "back-milk", "Enter").handled).toBe(false);
  });

  it("leaves other keys to the field, keeping the choice", () => {
    expect(stepChoice(keys, "product-oat", "a")).toEqual({
      active: "product-oat",
      pick: null,
      handled: false,
    });
  });
});

describe("suggestionKey and optionId", () => {
  it("tells a checked item from a product with the same id", () => {
    expect(suggestionKey({ id: "x", kind: "back" })).not.toBe(
      suggestionKey({ id: "x", kind: "product" }),
    );
  });

  it("builds an option's element id from the strip's", () => {
    expect(optionId("list-1-suggestions", "back-milk")).toBe("list-1-suggestions-back-milk");
  });
});
