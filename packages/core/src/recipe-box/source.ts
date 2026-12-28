// source.ts: what importing a recipe box needs of a service: its recipes, one recipe in Lantern's fields, and its
// photo, whatever the service's own API; and the helpers its readers share.

import type { RecipeStep } from "@app/shared";
import type { ServiceCodes } from "../net/service-call";

/** A recipe in the box, as the list to choose from shows it. */
export interface BoxRecipeSummary {
  /** The service's own id for it: Mealie's slug, Tandoor's number. */
  readonly id: string;
  readonly title: string;
}

/** A recipe read whole, in the fields Lantern writes a recipe with. */
export interface BoxRecipe {
  readonly id: string;
  readonly title: string;
  readonly servings: number | null;
  readonly yieldText: string | null;
  readonly prepMinutes: number | null;
  readonly cookMinutes: number | null;
  readonly totalMinutes: number | null;
  /** One line per ingredient, as Lantern parses typed lines; a line ending in a colon starts a section. */
  readonly ingredientLines: readonly string[];
  readonly steps: readonly RecipeStep[];
  readonly tags: readonly string[];
  /** Where the recipe came from on the web; null for none. */
  readonly sourceUrl: string | null;
  /** 1 to 5; null for none. */
  readonly rating: number | null;
  readonly notes: string | null;
  /** The photo's path on the service, read with the token; null for none. */
  readonly photoPath: string | null;
}

/**
 * A service a recipe box is read from. Every call throws `UnavailableError` with a `RECIPE_BOX_ERROR_CODES` code when
 * the service can't be reached, refuses the token, lacks the recipe, or answers something unreadable.
 */
export interface RecipeBoxSource {
  /** Every recipe in the box. */
  recipes(): Promise<BoxRecipeSummary[]>;
  recipe(id: string): Promise<BoxRecipe>;
  /** A photo's bytes, up to {@link MAX_BOX_PHOTO_BYTES}. */
  photo(path: string): Promise<Uint8Array>;
}

/** Recipe import's codes for its calls (`RECIPE_BOX_ERROR_CODES`). */
export const BOX_CODES: ServiceCodes = {
  unreachable: "box_unreachable",
  unauthorized: "box_unauthorized",
  notFound: "box_not_found",
  badResponse: "box_bad_response",
};

/** The largest photo read: as the recipe photo pipeline downloads from a page (`downloadImage`). */
export const MAX_BOX_PHOTO_BYTES = 15 * 1024 * 1024;

/**
 * The first of some texts that isn't blank, trimmed and cut to a length: a service may send an empty string where it
 * has nothing.
 *
 * @param max - The longest text kept.
 * @param texts - The texts, in order of preference.
 * @returns The text, or null when every one is blank or missing.
 */
export function textOf(max: number, ...texts: (string | null | undefined)[]): string | null {
  for (const text of texts) {
    const trimmed = text?.trim().slice(0, max).trim() ?? "";
    if (trimmed !== "") return trimmed;
  }
  return null;
}

/**
 * A count of servings as Lantern keeps it: a whole number from 1 to 100.
 *
 * @param value - The service's number.
 * @returns The servings, or null for none or one out of range.
 */
export function servingsOf(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 100 ? rounded : null;
}

/**
 * Minutes as Lantern keeps them: whole, above zero, and at most a week.
 *
 * @param value - The service's minutes.
 * @returns The minutes, or null.
 */
export function minutesOf(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded > 0 && rounded <= 10_080 ? rounded : null;
}

/**
 * A rating as Lantern keeps it: 1 to 5 stars.
 *
 * @param value - The service's rating, on its own 0 to 5.
 * @returns The stars, or null for none.
 */
export function ratingOf(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

/**
 * A link Lantern keeps as a recipe's source: http or https, at most 2,048 characters.
 *
 * @param value - The service's link.
 * @returns The link, or null.
 */
export function linkOf(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = value.trim();
  if (text.length > 2048 || !/^https?:\/\//i.test(text)) return null;
  try {
    return new URL(text).href;
  } catch {
    return null;
  }
}

/**
 * Tags as Lantern keeps them: at most eight, each 1 to 30 characters, the first of each name.
 *
 * @param names - The service's tags.
 * @returns The tags.
 */
export function tagsOf(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const name of names) {
    const tag = name.trim().slice(0, 30).trim();
    if (tag === "" || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length === 8) break;
  }
  return tags;
}

/**
 * An ingredient line from its parts, when the service keeps no line as written: "1.5 cup flour, sifted".
 *
 * @param parts - The amount, unit, food, and note, any of them missing.
 * @param parts.amount - The amount; null or 0 for none.
 * @param parts.unit - The unit's name.
 * @param parts.food - The food's name.
 * @param parts.note - A note, after a comma.
 * @returns The line; empty when every part is.
 */
export function lineOf(parts: {
  readonly amount?: number | null;
  readonly unit?: string | null;
  readonly food?: string | null;
  readonly note?: string | null;
}): string {
  const amount = parts.amount == null || parts.amount === 0 ? "" : String(parts.amount);
  const head = [amount, parts.unit ?? "", parts.food ?? ""]
    .map((part) => part.trim())
    .filter(Boolean);
  const note = parts.note?.trim() ?? "";
  return [head.join(" "), note].filter(Boolean).join(", ").slice(0, 500);
}
