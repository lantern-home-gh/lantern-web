// caption.ts: a recipe read from a post's caption by the shape of its lines: a title, bulleted or measured
// ingredients under optional section lines, and numbered steps.

// Captions rarely have headings, so each line's marker decides what it is: a bullet or an amount is an ingredient, a
// number is a step, and a short line framed by emoji or ending in a colon is a section; a line holding a web address
// is none of them. Headings ("Ingredients", "Method"), when a caption has them, win. Pure: the caption is already read
// from its page (post.ts).

import { LIMITS, type ExtractedStep } from "./normalize";

/** What a caption gave. */
export interface CaptionRecipe {
  /** The first line, without its emoji, when the caption doesn't start with the recipe itself. */
  readonly title: string | null;
  /** Ingredient lines; a section is a line ending in a colon before its own, as the recipe box reads them. */
  readonly ingredientLines: readonly string[];
  /** How many of the lines are ingredients, not sections. */
  readonly ingredientCount: number;
  readonly steps: readonly ExtractedStep[];
  /** "Serves 4" and the like, from 1 to 100. */
  readonly servings: number | null;
  /** The caption without its hashtags, for manual entry's notes when no recipe is found. */
  readonly text: string;
}

/** Characters that show nothing: TikTok's captions carry byte-order marks before some lines' words. */
const INVISIBLE = /\u00ad|\u200b|\u200c|\u200d|\u2060|\ufeff/gu;
/** A line's run of hashtags at its end, or a line of nothing else. */
const TRAILING_TAGS = /(?:\s*#[\p{L}\p{N}_]+)+\s*$/u;
/** The `#` of a hashtag inside a sentence, which stays as its word. */
const HASH = /#(?=[\p{L}\p{N}_])/gu;
/** What decorates a line's ends: emoji, bullets, arrows, colons, and the like, never letters, digits, or brackets. */
const DECOR = String.raw`(?:[\s\p{Extended_Pictographic}\p{Emoji_Modifier}:\uff1a\-\u2013\u2014\u2022\u00b7*\u25aa\u25ab\u25e6\u25cf\u25cb\u25ba\u25b8\u25b9\u27a4\u2794\u2192\u2193\u2713\u2714|~_=]|\ufe0f|\u200d|\u20e3)`;
const LEAD = new RegExp(`^${DECOR}*`, "u");
const TRAIL = new RegExp(`${DECOR}*$`, "u");
const BULLET =
  /[-\u2013\u2014\u2022\u00b7*\u25aa\u25ab\u25e6\u25cf\u25cb\u25ba\u25b8\u25b9\u27a4\u2794\u2192\u2713\u2714]/u;
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
/** A keycap number, "1️⃣". */
const KEYCAP = /^\s*(\d{1,2})\ufe0f?\u20e3\s*/u;
/**
 * "1. Add", "2) Stir", "3- Bake", "Step 4: Serve", and the "1. " of a numbered "1. 2 eggs", but not "1.5 cups",
 * "2-4 cloves", "1 lb.", or a title's "5-Minute Ramen": a number's separator is followed by a space or a word, and a
 * dash by a space, since a dash joined to a word makes one word of them.
 */
const NUMBERED =
  /^(?:step\s*\d{1,2}\s*[.):\-\u2013\u2014]?\s*|\d{1,2}\s*[.)]\s+|\d{1,2}\s*[.):]\s*(?=[\p{L}"'(])|\d{1,2}\s*[-\u2013\u2014]\s+(?=[\p{L}"'(]))/iu;
/** A line starting with an amount: a digit or a vulgar fraction. */
const QUANTITY = /^[\d\u00bc-\u00be\u2150-\u215e]/u;
/**
 * A number joined to its word by a dash ("5-Minute", "3-Ingredient"), or followed by minutes, hours, or ingredients
 * after a space ("15 Minute", "30 mins", "3 Ingredient"): on a caption's first line, its title, since no ingredient is
 * measured in minutes. "1 mint sprig" and "2 minced shallots" aren't, the word having to end there.
 */
const TITLE_NUMBER =
  /^\d{1,3}(?:[-\u2010\u2011]\p{L}|\s+(?:minutes?|mins?|hours?|hrs?|ingredients?)(?![\p{L}\p{N}]))/iu;
/** A heading's words, as captions write them, with an optional "(serves 4)" and an inline list after a colon. */
const HEADING =
  /^(?:(?:the|my)\s+)?(ingredients?|what\s+you(?:'|\u2019)?ll\s+need|what\s+you\s+need|you(?:'|\u2019)?ll\s+need|shopping\s+list|instructions?|method|directions?|steps|preparation|procedure|how\s+to\s+make(?:\s+it)?)\s*(?:\([^)]*\))?\s*(?:[:\uff1a\-\u2013\u2014]\s*(.*))?$/iu;
const SERVINGS =
  /\b(?:serves|servings?|portions?|feeds|makes|yields?)\s*[:\uff1a]?\s*(\d{1,3})\b|\b(\d{1,3})\s*(?:servings|portions|people)\b/iu;

/** A web address: a line holding one is a link to follow ("Full recipe: https://…"), never an ingredient or a step. */
const LINK = /\bhttps?:\/\/\S|\bwww\.\S+\.\p{L}/iu;
/** A line saying the servings and nothing else: "Serves 2", "Servings: 4", "Makes 12 cookies", "4 servings". */
const SERVINGS_LINE =
  /^(?:(?:serves|servings?|portions?|feeds|makes|yields?)\s*[:\uff1a]?\s*\d{1,3}(?:\s+\p{L}+)?|\d{1,3}\s*(?:servings|portions|people))[.!]?$/iu;
/** Five words or more ending as a sentence ends: an emoji line written so is the creator talking, not an ingredient. */
const SENTENCE = /^(?:\S+\s+){4,}\S*[.!?]$/u;
/** A section line is at most this long; longer is a sentence. */
const MAX_SECTION = 60;
/**
 * An unmarked line after the ingredients longer than this is an instruction, not an ingredient; on the line after a
 * caption's first, the creator talking, so that first line is its title.
 */
const MAX_PLAIN_INGREDIENT = 80;
/** The recipe box's longest notes. */
const MAX_NOTES = 5000;

type Kind =
  "blank" | "ingredients-heading" | "steps-heading" | "numbered" | "item" | "section" | "plain";

interface Line {
  readonly kind: Kind;
  /** The words, without the marker or decoration. */
  readonly text: string;
  /** A heading's inline content, after its colon. */
  readonly rest?: string;
  /** Whether the line ended in a colon, which a title never does. */
  readonly colon?: boolean;
  /**
   * An item's marker: an amount, a bullet, or an emoji; an emoji, or a number of minutes or ingredients ("5-Minute",
   * "15 Minute"), marks a caption's first line as its title.
   */
  readonly marker?: "amount" | "titled" | "bullet" | "emoji";
  /** Whether an item starts with a bullet or an emoji, whatever its marker: "• 2 tbsp honey"'s is its amount. */
  readonly bulleted?: boolean;
  /** Whether an emoji's item reads as a sentence ("📌 Full recipe is in the pinned comment."). */
  readonly sentence?: boolean;
}

/**
 * A caption line without what shows nothing and its hashtags, whitespace collapsed.
 *
 * @param raw - The line.
 * @returns It, cleaned.
 */
function tidy(raw: string): string {
  return raw
    .replace(INVISIBLE, "")
    .normalize("NFC")
    .replace(TRAILING_TAGS, "")
    .replace(HASH, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * What a line is, by its marker.
 *
 * @param raw - The line.
 * @returns Its kind and its words.
 */
function classify(raw: string): Line {
  const tidied = tidy(raw);
  if (tidied === "" || LINK.test(tidied)) return { kind: "blank", text: "" };
  // "Serves 2" on its own line: the servings are read from the whole caption, and the line is neither an ingredient
  // nor a step.
  if (SERVINGS_LINE.test(tidied)) return { kind: "blank", text: "" };
  const keycap = KEYCAP.exec(tidied);
  if (keycap !== null) return { kind: "numbered", text: words(tidied.slice(keycap[0].length)) };
  const lead = LEAD.exec(tidied)?.[0] ?? "";
  const body = tidied.slice(lead.length);
  const trail = TRAIL.exec(body)?.[0] ?? "";
  const core = body.slice(0, body.length - trail.length).trim();
  if (core === "") return { kind: "blank", text: "" };
  const heading = HEADING.exec(core) ?? HEADING.exec(body.trim());
  if (heading !== null) {
    const steps = /^(?:instructions?|method|directions?|steps|preparation|procedure|how)/iu.test(
      heading[1] ?? "",
    );
    return {
      kind: steps ? "steps-heading" : "ingredients-heading",
      text: "",
      rest: (heading[2] ?? "").trim(),
    };
  }
  const numbered = NUMBERED.exec(body);
  if (numbered !== null) {
    const text = words(body.slice(numbered[0].length));
    return text === "" ? { kind: "blank", text } : { kind: "numbered", text };
  }
  const colon = /[:\uff1a]/u.test(trail);
  const text = words(body);
  const bulleted = BULLET.test(lead) || PICTOGRAPH.test(lead);
  if (QUANTITY.test(body) && !colon) {
    return { kind: "item", text, marker: TITLE_NUMBER.test(body) ? "titled" : "amount", bulleted };
  }
  const framed = PICTOGRAPH.test(lead) && PICTOGRAPH.test(trail);
  if ((colon || framed) && core.length <= MAX_SECTION) {
    return { kind: "section", text: core, colon };
  }
  if (BULLET.test(lead)) return { kind: "item", text, marker: "bullet", bulleted };
  if (PICTOGRAPH.test(lead)) {
    const sentence = SENTENCE.test(text);
    return { kind: "item", text, marker: "emoji", bulleted, ...(sentence ? { sentence } : {}) };
  }
  return { kind: "plain", text };
}

/**
 * A line's words: its trailing emoji and colons dropped, its own punctuation kept.
 *
 * @param text - The line after its marker.
 * @returns The words.
 */
function words(text: string): string {
  return text.replace(TRAIL, "").trim();
}

/**
 * Splits a heading's inline list ("Ingredients: 2 eggs, 1 cup milk").
 *
 * @param rest - What followed the heading's colon.
 * @param steps - Whether it lists steps, which split at their numbers, or ingredients, at commas and bullets.
 * @returns The parts, cleaned.
 */
function inline(rest: string, steps: boolean): string[] {
  const parts = steps
    ? rest.split(/\s+(?=(?:step\s*)?\d{1,2}[.)]\s+\p{L})/iu)
    : rest.split(/\s*[,;\u2022]\s*|\s+[-\u2013\u2014]\s+/u);
  return parts.map((part) => classify(part).text).filter((part) => part !== "");
}

/**
 * A caption with one line per line: a caption that comes as one line, as TikTok's `desc` joins them, is broken before
 * its bullets, numbered steps, and headings.
 *
 * @param caption - The caption.
 * @returns Its lines.
 */
function captionLines(caption: string): string[] {
  const text = caption.replace(/\r\n?/g, "\n");
  if (text.includes("\n")) return text.split("\n");
  return text
    .replace(/\s+(?=[-\u2013\u2014\u2022]\s+\S)/gu, "\n")
    .replace(/\s+(?=\d{1,2}[.)]\s+\p{L})/gu, "\n")
    .replace(/\s+(?=(?:ingredients?|instructions|method|directions|steps)\s*[:\uff1a])/giu, "\n")
    .split("\n");
}

/**
 * A post's own title as a recipe's (a YouTube video's): without what shows nothing, its hashtags, and the emoji and
 * bullets at its ends, as a caption's title line is read.
 *
 * @param raw - The title, as the site gives it.
 * @returns It, cleaned and within the recipe box's limit, or null when nothing is left.
 */
export function captionTitle(raw: string): string | null {
  const tidied = tidy(raw);
  const title = words(tidied.slice(LEAD.exec(tidied)?.[0].length ?? 0));
  return title === "" ? null : title.slice(0, LIMITS.title);
}

/**
 * Reads a recipe from a caption.
 *
 * @param caption - The caption, its lines separated by line breaks.
 * @returns The title, ingredient lines with their sections, steps, servings, and the caption's text.
 */
export function captionRecipe(caption: string): CaptionRecipe {
  const lines = captionLines(caption).map(classify);
  let state: "intro" | "ingredients" | "steps" = "intro";
  let headed = false;
  // Set inside the loop's callback, which TypeScript doesn't follow, hence the cast.
  let title = null as string | null;
  const ingredientLines: string[] = [];
  let ingredientCount = 0;
  const steps: ExtractedStep[] = [];
  let section: string | undefined;
  const addIngredient = (text: string) => {
    state = "ingredients";
    ingredientLines.push(text.slice(0, LIMITS.ingredientLength));
    ingredientCount += 1;
  };
  const addStep = (text: string) => {
    state = "steps";
    steps.push({
      text: text.slice(0, LIMITS.stepLength),
      ...(section === undefined ? {} : { section }),
    });
  };
  const addSection = (text: string) => {
    if (state === "steps") section = text.slice(0, 200);
    else {
      state = "ingredients";
      ingredientLines.push(`${text.slice(0, 99)}:`);
    }
  };
  // Before an Ingredients heading, the lines are the creator's introduction, even one starting with a number ("5
  // minutes, one pan…"): only the title is read from them.
  const heading = lines.findIndex((line) => line.kind === "ingredients-heading");
  lines.forEach((line, index) => {
    const blockStart = index === 0 || lines[index - 1]?.kind === "blank";
    const next = lines.slice(index + 1).find((after) => after.kind !== "blank");
    const introduction = state === "intro" && index < heading;
    switch (line.kind) {
      case "blank":
        break;
      case "ingredients-heading":
        state = "ingredients";
        headed = true;
        inline(line.rest ?? "", false).forEach(addIngredient);
        break;
      case "steps-heading":
        state = "steps";
        section = undefined;
        inline(line.rest ?? "", true).forEach(addStep);
        break;
      case "numbered":
        if (state === "ingredients" && headed) addIngredient(line.text);
        else addStep(line.text);
        break;
      case "item":
        if (state === "steps") addStep(line.text);
        else if (
          state === "intro" &&
          title === null &&
          (introduction ||
            line.marker === "emoji" ||
            line.marker === "titled" ||
            // "10 Best Cookies Ever" before a paragraph of the creator talking: a list of ingredients would go on
            // with another ingredient, not a sentence.
            (line.marker === "amount" &&
              next?.kind === "plain" &&
              next.text.length > MAX_PLAIN_INGREDIENT))
        ) {
          title = line.text;
        } else if (!introduction && !(state === "intro" && line.sentence === true)) {
          // An emoji line written as a sentence is the creator still talking: it doesn't start the ingredients.
          addIngredient(line.text);
        }
        break;
      case "section":
        if (state === "intro" && title === null && line.colon !== true) title = line.text;
        else if (!introduction) addSection(line.text);
        break;
      default:
        if (state === "intro") title ??= line.text;
        else if (state === "steps") addStep(line.text);
        else if (
          blockStart &&
          next?.kind === "item" &&
          line.text.length <= MAX_SECTION &&
          // Under a heading, only before items starting with bullets or emoji, which it doesn't ("For Topping"):
          // before items marked by their amounts alone, a plain line may be an ingredient too ("Salt").
          (!headed || next.bulleted === true)
        ) {
          addSection(line.text);
        } else if (!headed && line.text.length > MAX_PLAIN_INGREDIENT) addStep(line.text);
        else addIngredient(line.text);
    }
  });
  const servingsMatch = SERVINGS.exec(caption);
  const servings = Number(servingsMatch?.[1] ?? servingsMatch?.[2] ?? Number.NaN);
  return {
    title: title === null ? null : title.slice(0, LIMITS.title),
    ingredientLines: ingredientLines.slice(0, LIMITS.ingredientLines),
    ingredientCount,
    steps: steps.slice(0, LIMITS.steps),
    servings: Number.isInteger(servings) && servings >= 1 && servings <= 100 ? servings : null,
    text: captionLines(caption)
      .map((line) => line.replace(INVISIBLE, "").replace(TRAILING_TAGS, "").trimEnd())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, MAX_NOTES),
  };
}
