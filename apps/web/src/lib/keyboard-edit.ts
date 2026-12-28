// keyboard-edit.ts: the on-screen keyboard's layouts and what each key does to a field. Pure, so the display's keyboard
// (display/keyboard.tsx) only reads a field's text and selection and applies the edit this returns.

/** Rows of character keys. */
export type KeyRows = readonly (readonly string[])[];

/** A language's keyboard: the letters, and the page of digits and punctuation behind ?123. */
export interface KeyboardLayout {
  readonly letters: KeyRows;
  readonly symbols: KeyRows;
}

const QWERTY: KeyboardLayout = {
  letters: [
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
    ["z", "x", "c", "v", "b", "n", "m", ",", "."],
  ],
  // What lists and events need beside digits: ½ for recipes, ' for names, / and - for dates and sizes.
  symbols: [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["-", "/", ":", ";", "(", ")", "&", "@", '"'],
    ["½", "'", "?", "!", ",", ".", "#", "%", "+"],
  ],
};

/** Layouts by language; English until another language ships. */
export const KEYBOARD_LAYOUTS: Readonly<Record<string, KeyboardLayout>> = { en: QWERTY };

/**
 * The layout for a locale.
 *
 * @param locale - A BCP 47 tag, such as "en-GB".
 * @returns Its language's layout, or English's.
 */
export function layoutFor(locale: string): KeyboardLayout {
  return KEYBOARD_LAYOUTS[locale.split("-")[0]?.toLowerCase() ?? ""] ?? QWERTY;
}

/** A key press. */
export type KeyPress =
  | { readonly kind: "char"; readonly char: string }
  | { readonly kind: "space" }
  | { readonly kind: "backspace" }
  | { readonly kind: "enter" };

/** A field's text and selection; `start` equals `end` for a caret. */
export interface FieldState {
  readonly value: string;
  readonly start: number;
  readonly end: number;
  /** A textarea, where Enter is a line break rather than a submit. */
  readonly multiline: boolean;
}

/** What a key does: replace a range with text (the caret ending after it), submit the field's form, or nothing. */
export type KeyEdit =
  | {
      readonly kind: "replace";
      readonly text: string;
      readonly start: number;
      readonly end: number;
    }
  | { readonly kind: "submit" }
  | { readonly kind: "none" };

/**
 * What a key press does to a field.
 *
 * @param field - The field's text and selection.
 * @param key - The key.
 * @returns The edit: typed text replaces the selection; Backspace deletes the selection, or the character before the
 *   caret (both halves of an emoji), or nothing at the start; Enter submits a one-line field.
 */
export function editFor(field: FieldState, key: KeyPress): KeyEdit {
  const { length } = field.value;
  const start = Math.max(0, Math.min(field.start, field.end, length));
  const end = Math.min(length, Math.max(field.start, field.end, start));
  switch (key.kind) {
    case "char":
      return { kind: "replace", text: key.char, start, end };
    case "space":
      return { kind: "replace", text: " ", start, end };
    case "enter":
      return field.multiline ? { kind: "replace", text: "\n", start, end } : { kind: "submit" };
    case "backspace": {
      if (start !== end) return { kind: "replace", text: "", start, end };
      if (start === 0) return { kind: "none" };
      const low = field.value.charCodeAt(start - 1);
      const high = field.value.charCodeAt(start - 2);
      const pair = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
      return { kind: "replace", text: "", start: start - (pair ? 2 : 1), end: start };
    }
  }
}

/**
 * Whether the next letter starts a sentence, so the keyboard shifts by itself: an empty field, or after a full
 * stop, a question or exclamation mark, or a line break.
 *
 * @param value - The field's text.
 * @param caret - Where the next letter goes.
 * @returns True to shift.
 */
export function startsSentence(value: string, caret: number): boolean {
  const before = value.slice(0, caret);
  return before.trim() === "" || /[.!?]\s+$/.test(before) || before.endsWith("\n");
}

/**
 * A character key's character.
 *
 * @param char - The key's character, lower case.
 * @param shift - Whether shift is on.
 * @returns The character typed.
 */
export function keyChar(char: string, shift: boolean): string {
  return shift ? char.toLocaleUpperCase() : char;
}
