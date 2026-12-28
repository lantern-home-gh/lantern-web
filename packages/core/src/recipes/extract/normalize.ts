// normalize.ts: a recipe's values as Lantern stores them, from the loose shapes schema.org allows and sites use.

// Text with entities and tags, ISO 8601 durations written every which way, yields, images in five shapes, instructions
// as strings, steps, sections, and lists, each within the recipe box's limits. JSON-LD (#237) and microdata (#238) both
// read through it.

import { Temporal } from "@app/shared";
import { htmlToText, type Parse5 } from "./html";
import { hasType, isNode, type Deref } from "./jsonld";

/** The recipe box's limits (#241), applied at import so nothing is cut later. */
export const LIMITS = {
  title: 200,
  ingredientLines: 200,
  ingredientLength: 500,
  steps: 200,
  stepLength: 5000,
  tags: 8,
  tagLength: 30,
  yieldLength: 100,
  images: 10,
} as const;

/** A step as the recipe box stores it: its text, and the section it belongs to, if any. */
export interface ExtractedStep {
  readonly text: string;
  readonly section?: string;
}

const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i;
const TAG = /<\/?[a-z][^<>]*>/i;

/**
 * A value as clean text: entities decoded and tags stripped, with line breaks for `<br>` and blocks, then once more
 * when that leaves entities or tags (some sites encode their JSON-LD twice); NFC; each line's whitespace collapsed;
 * blank lines dropped.
 *
 * @param parse5 - The loaded parser.
 * @param value - A string, or a number; anything else is empty.
 * @returns The text, its lines separated by `\n`.
 */
export function cleanText(parse5: Parse5, value: unknown): string {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return "";
  let text = htmlToText(parse5, value);
  if (ENTITY.test(text) || TAG.test(text)) text = htmlToText(parse5, text);
  return text
    .normalize("NFC")
    .split(/\r?\n|\r/)
    .map((line) => line.replace(/[\s\xa0]+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}

/**
 * A value as one line of clean text.
 *
 * @param parse5 - The loaded parser.
 * @param value - A string or number.
 * @returns The text with its lines joined by spaces.
 */
export function cleanLine(parse5: Parse5, value: unknown): string {
  return cleanText(parse5, value).replace(/\n/g, " ");
}

/** Durations count from a fixed date: weeks and days need one, and a plain date has no DST to shift them. */
const RELATIVE_TO = Temporal.PlainDate.from("2026-01-05");
const WEEK_MINUTES = 7 * 24 * 60;

/**
 * Minutes from a duration written loosely ("1 hour 30 mins", "1h30m", or ISO with a part missing).
 *
 * @param text - The duration.
 * @returns The minutes, or null when no part is recognized.
 */
function looseMinutes(text: string): number | null {
  const factors: Readonly<Record<string, number>> = { d: 1440, h: 60, m: 1 };
  let minutes = 0;
  let matched = false;
  for (const match of text.matchAll(
    /(\d+(?:[.,]\d+)?)\s*(d(?:ays?)?|h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?)(?![a-z])/gi,
  )) {
    const unit = match[2]?.[0]?.toLowerCase() ?? "";
    minutes += Number((match[1] ?? "0").replace(",", ".")) * (factors[unit] ?? 0);
    matched = true;
  }
  return matched ? minutes : null;
}

/**
 * Minutes from a schema.org Duration: ISO 8601 through Temporal ("PT1H30M", "pt20m", "PT1.5H", "P0DT1H20M", "P1W"),
 * with spaces ignored, and a loose reading when Temporal refuses it.
 *
 * @param value - The duration.
 * @returns Whole minutes; null for none, zero, negative, over a week, or unreadable.
 */
export function parseMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, "").toUpperCase();
  if (text === "" || text.startsWith("-")) return null;
  let minutes: number | null;
  try {
    minutes = Temporal.Duration.from(text).total({ unit: "minutes", relativeTo: RELATIVE_TO });
  } catch {
    minutes = looseMinutes(value);
  }
  if (minutes === null || !Number.isFinite(minutes)) return null;
  const rounded = Math.round(minutes);
  return rounded <= 0 || rounded > WEEK_MINUTES ? null : rounded;
}

/**
 * Servings and a yield's words from `recipeYield`: a number, text ("4 servings", "Makes 12"), a QuantitativeValue, or
 * several of these. Servings are the first whole number from 1 to 100; the words are the longest text that is more than
 * a bare number.
 *
 * @param parse5 - The loaded parser.
 * @param value - The yield.
 * @returns The servings and the words, either null when absent.
 */
export function parseYield(
  parse5: Parse5,
  value: unknown,
): { readonly servings: number | null; readonly yieldText: string | null } {
  const texts = (Array.isArray(value) ? value : [value])
    .map((item) =>
      isNode(item)
        ? cleanLine(
            parse5,
            [cleanLine(parse5, item.value), cleanLine(parse5, item.unitText)].join(" "),
          )
        : cleanLine(parse5, item),
    )
    .filter((text) => text !== "");
  let servings: number | null = null;
  for (const text of texts) {
    const count = Number(/\d+/.exec(text)?.[0] ?? Number.NaN);
    if (Number.isInteger(count) && count >= 1 && count <= 100) {
      servings = count;
      break;
    }
  }
  const words = texts.filter((text) => !/^\d+$/.test(text)).sort((a, b) => b.length - a.length)[0];
  return { servings, yieldText: words === undefined ? null : words.slice(0, LIMITS.yieldLength) };
}

/**
 * A size from a property that may be a number, "1200", "1200px", or a QuantitativeValue.
 *
 * @param value - The width or height.
 * @returns Pixels, or null.
 */
function pixels(value: unknown): number | null {
  const raw = isNode(value) ? value.value : value;
  const number =
    typeof raw === "number" ? raw : Number.parseFloat(typeof raw === "string" ? raw : "");
  return Number.isFinite(number) && number > 0 ? number : null;
}

/**
 * An http(s) address resolved against a base.
 *
 * @param url - As written: absolute, relative, or protocol-relative.
 * @param base - The absolute base.
 * @returns The absolute address, or null for another scheme (`data:`, `javascript:`) or nonsense.
 */
export function resolveHttp(url: unknown, base: string): string | null {
  if (typeof url !== "string" || url.trim() === "") return null;
  try {
    const resolved = new URL(url.trim(), base);
    return resolved.protocol === "http:" || resolved.protocol === "https:" ? resolved.href : null;
  } catch {
    return null;
  }
}

/** An image the page offers, with its size when known. */
interface ImageCandidate {
  readonly url: string;
  readonly area: number | null;
}

/** WordPress's crop suffix, as in `chicken-500x375.jpg`. */
const CROP = /-(\d{2,5})x(\d{2,5})(?=\.[a-z0-9]{3,4}(?:[?#]|$))/i;

/**
 * The recipe's images, largest first, then the page's fallbacks. Images may be strings, arrays, ImageObjects
 * (`contentUrl` or `url`, `width` and `height`), or `@id` references to them; a size not given is read from a
 * WordPress crop suffix, and an unsized original listed beside its crops ranks above them. Known sizes sort first,
 * largest first; the rest keep their order; then come the recipe's `thumbnailUrl`, og:image, and twitter:image. Each
 * resolves against the base, http(s) only, once.
 *
 * @param image - The recipe's `image`.
 * @param fallbacks - The thumbnail and the page's card images, in that order.
 * @param base - What relative addresses resolve against: the page's `<base>`, or else its final address.
 * @param deref - Follows `@id` references.
 * @returns At most ten addresses.
 */
export function imageUrls(
  image: unknown,
  fallbacks: readonly unknown[],
  base: string,
  deref: Deref,
): string[] {
  const candidates: ImageCandidate[] = [];
  const visit = (value: unknown, depth: number) => {
    if (depth > 4) return;
    const node = deref(value);
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node === "string") {
      const url = resolveHttp(node, base);
      const size = CROP.exec(node);
      if (url !== null) {
        candidates.push({ url, area: size === null ? null : Number(size[1]) * Number(size[2]) });
      }
      return;
    }
    if (!isNode(node)) return;
    const address: unknown = Array.isArray(node.contentUrl)
      ? node.contentUrl[0]
      : (node.contentUrl ?? node.url);
    const url = resolveHttp(address, base);
    const width = pixels(node.width);
    const height = pixels(node.height);
    if (url !== null) {
      candidates.push({ url, area: width === null || height === null ? null : width * height });
    }
  };
  visit(image, 0);
  // An unsized original is larger than any of its crops.
  const sized = candidates.map((candidate) => {
    if (candidate.area !== null) return candidate;
    const crops = candidates.filter(
      (other) => other.area !== null && other.url.replace(CROP, "") === candidate.url,
    );
    return crops.length === 0
      ? candidate
      : { ...candidate, area: Math.max(...crops.map((crop) => crop.area ?? 0)) + 1 };
  });
  const sorted = [
    ...sized
      .filter((candidate) => candidate.area !== null)
      .sort((a, b) => (b.area ?? 0) - (a.area ?? 0)),
    ...sized.filter((candidate) => candidate.area === null),
  ].map((candidate) => candidate.url);
  for (const fallback of fallbacks) {
    const url = resolveHttp(deref(fallback), base);
    if (url !== null) sorted.push(url);
  }
  return [...new Set(sorted)].slice(0, LIMITS.images);
}

/** Step numbering a site wrote into the text: "1.", "2)", "Step 3:", leaving "1.5 hours" and "350°F" alone. */
const NUMBERING = /^(?:step\s*\d+\s*[.:)-]?\s*|\d+\s*[.):]\s+)/i;

/**
 * A recipe's steps from `recipeInstructions`: plain text (a step per line), arrays, HowToStep (`text`, else its
 * HowToDirection and HowToTip items, else `name`; one step however many lines its text has), HowToSection (whose name
 * becomes its steps' section), ItemList and ListItem, with numbering stripped, at most 200 steps of 5,000 characters.
 *
 * @param parse5 - The loaded parser.
 * @param instructions - The instructions.
 * @param deref - Follows `@id` references.
 * @returns The steps, in order.
 */
export function instructionSteps(
  parse5: Parse5,
  instructions: unknown,
  deref: Deref,
): ExtractedStep[] {
  const steps: ExtractedStep[] = [];
  const add = (text: unknown, section: string | null, split: boolean) => {
    const cleaned = cleanText(parse5, text);
    for (const line of split ? cleaned.split("\n") : [cleaned.replace(/\n/g, " ")]) {
      const step = line.replace(NUMBERING, "").trim().slice(0, LIMITS.stepLength);
      if (step === "" || steps.length >= LIMITS.steps) continue;
      steps.push(section === null ? { text: step } : { text: step, section });
    }
  };
  const visit = (value: unknown, section: string | null, depth: number) => {
    if (depth > 8 || steps.length >= LIMITS.steps) return;
    const node = deref(value);
    if (typeof node === "string" || typeof node === "number") {
      add(node, section, true);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item, section, depth + 1);
      return;
    }
    if (!isNode(node)) return;
    if (hasType(node, "HowToSection")) {
      const name = cleanLine(parse5, node.name);
      visit(
        node.itemListElement ?? node.steps,
        name === "" ? section : name.slice(0, LIMITS.title),
        depth + 1,
      );
      return;
    }
    const text = node.text ?? node.description;
    if (typeof text === "string" && text.trim() !== "") add(text, section, false);
    else if (node.itemListElement !== undefined) visit(node.itemListElement, section, depth + 1);
    else if (hasType(node, "ListItem") && node.item !== undefined) {
      visit(node.item, section, depth + 1);
    } else if (typeof node.name === "string") add(node.name, section, false);
  };
  visit(instructions, null, 0);
  return steps;
}

/**
 * Ingredient lines from `recipeIngredient` (or the older `ingredients`): a list of text, or one text of lines, at most
 * 200 lines of 500 characters.
 *
 * @param parse5 - The loaded parser.
 * @param ingredients - The ingredients.
 * @returns The lines, as written, cleaned.
 */
export function ingredientLines(parse5: Parse5, ingredients: unknown): string[] {
  const values: readonly unknown[] = Array.isArray(ingredients) ? ingredients : [ingredients];
  return values
    .flatMap((value) => (isNode(value) ? [value.text ?? value.name] : [value]))
    .flatMap((value) => cleanText(parse5, value).split("\n"))
    .filter((line) => line !== "")
    .map((line) => line.slice(0, LIMITS.ingredientLength))
    .slice(0, LIMITS.ingredientLines);
}

/**
 * Tags from the category, the cuisine, and the keywords (text separated by commas, or lists), in that order: at most
 * 8, each once whatever its case; longer than 30 characters is a sentence, not a tag, and is dropped.
 *
 * @param parse5 - The loaded parser.
 * @param sources - `recipeCategory`, `recipeCuisine`, and `keywords`.
 * @returns The tags.
 */
export function recipeTags(parse5: Parse5, sources: readonly unknown[]): string[] {
  const tags = new Map<string, string>();
  for (const source of sources) {
    const values: readonly unknown[] = Array.isArray(source) ? source : [source];
    for (const value of values) {
      const text = isNode(value) ? value.name : value;
      for (const tag of cleanLine(parse5, text).split(",")) {
        const trimmed = tag.trim();
        const key = trimmed.toLocaleLowerCase();
        if (trimmed !== "" && trimmed.length <= LIMITS.tagLength && !tags.has(key)) {
          tags.set(key, trimmed);
        }
      }
    }
  }
  return [...tags.values()].slice(0, LIMITS.tags);
}
