// keyboard-edit.test.ts: what the display keyboard's keys do to a field.

// Typing at the caret and over a selection, Backspace (at the start, over a selection, and over an emoji), Enter in
// one-line and multi-line fields, and when shift comes on by itself.

import { describe, expect, it } from "vitest";
import { editFor, keyChar, layoutFor, startsSentence, type FieldState } from "./keyboard-edit";

/**
 * A one-line field.
 *
 * @param value - Its text.
 * @param start - The selection's start.
 * @param end - Its end; the caret when left out.
 * @returns The field.
 */
const field = (value: string, start: number, end = start): FieldState => ({
  value,
  start,
  end,
  multiline: false,
});

describe("editFor", () => {
  it("LST-4: types at the caret", () => {
    expect(editFor(field("Mlk", 1), { kind: "char", char: "i" })).toEqual({
      kind: "replace",
      text: "i",
      start: 1,
      end: 1,
    });
  });

  it("types over a selection, whichever way it was made", () => {
    expect(editFor(field("Milk", 3, 0), { kind: "space" })).toEqual({
      kind: "replace",
      text: " ",
      start: 0,
      end: 3,
    });
  });

  it("deletes nothing with Backspace at the start, the selection when there is one, and a whole emoji", () => {
    expect(editFor(field("Milk", 0), { kind: "backspace" })).toEqual({ kind: "none" });
    expect(editFor(field("Milk", 1, 3), { kind: "backspace" })).toEqual({
      kind: "replace",
      text: "",
      start: 1,
      end: 3,
    });
    expect(editFor(field("Cake 🎂", 7), { kind: "backspace" })).toEqual({
      kind: "replace",
      text: "",
      start: 5,
      end: 7,
    });
  });

  it("submits a one-line field with Enter, and breaks the line in a multi-line one", () => {
    expect(editFor(field("Milk", 4), { kind: "enter" })).toEqual({ kind: "submit" });
    expect(editFor({ ...field("Milk", 4), multiline: true }, { kind: "enter" })).toEqual({
      kind: "replace",
      text: "\n",
      start: 4,
      end: 4,
    });
  });
});

describe("shift", () => {
  it("comes on at the start of a sentence", () => {
    expect(startsSentence("", 0)).toBe(true);
    expect(startsSentence("Done. ", 6)).toBe(true);
    expect(startsSentence("Milk", 4)).toBe(false);
    expect(startsSentence("Milk and ", 9)).toBe(false);
  });

  it("types capitals", () => {
    expect(keyChar("m", true)).toBe("M");
    expect(keyChar("½", true)).toBe("½");
  });
});

describe("layoutFor", () => {
  it("falls back to English", () => {
    expect(layoutFor("en-GB")).toBe(layoutFor("fr-FR"));
    expect(layoutFor("en-GB").symbols.flat()).toEqual(
      expect.arrayContaining([",", ".", "-", "'", "/", "½"]),
    );
  });
});
