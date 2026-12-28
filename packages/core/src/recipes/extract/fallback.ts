// fallback.ts: a recipe's ingredients and steps from a page with no structured data, read from its headings:
// "Ingredients" followed by a list, and "Method" or the like followed by a list or paragraphs.

// It only prefills manual entry, which the member checks; it is never saved on its own.

import { elementsOf, textOf, type HtmlDocument, type HtmlElement, type Parse5 } from "./html";
import { LIMITS, cleanLine, type ExtractedStep } from "./normalize";

const INGREDIENTS = /\bingredients?\b/i;
const METHOD = /\b(?:instructions|method|directions|steps|preparation)\b/i;
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

/** A heading longer than this is a sentence that mentions ingredients, not a heading for them. */
const MAX_HEADING = 60;

/**
 * Whether an element is a paragraph whose words are all bold: what pages without heading tags use as one.
 *
 * @param element - The element.
 * @returns True for `<p><strong>Ingredients</strong></p>` and the like.
 */
function isBoldParagraph(element: HtmlElement): boolean {
  if (element.tagName !== "p") return false;
  const bold = [...elementsOf(element)]
    .filter((child) => child.tagName === "strong" || child.tagName === "b")
    .map(textOf)
    .join("");
  const all = textOf(element);
  return bold.trim() !== "" && bold.replace(/\s+/g, "") === all.replace(/\s+/g, "");
}

/**
 * A heading's text, when the element is one: an `h1` to `h6`, or an all-bold paragraph.
 *
 * @param element - The element.
 * @returns Its text, or null when it isn't a heading or is too long to be one.
 */
function headingText(element: HtmlElement): string | null {
  if (!HEADINGS.has(element.tagName) && !isBoldParagraph(element)) return null;
  const text = textOf(element).replace(/\s+/g, " ").trim();
  return text.length > 0 && text.length <= MAX_HEADING ? text : null;
}

/**
 * Whether one element is inside another.
 *
 * @param element - The element.
 * @param ancestor - The possible ancestor.
 * @returns True when it is.
 */
function within(element: HtmlElement, ancestor: HtmlElement): boolean {
  for (
    let parent = element.parentNode;
    parent !== null;
    parent = "parentNode" in parent ? parent.parentNode : null
  ) {
    if (parent === ancestor) return true;
  }
  return false;
}

/**
 * Ingredient lines and steps found under a page's headings.
 *
 * @param parse5 - The loaded parser.
 * @param document - The parsed page.
 * @returns The lines under the first ingredients heading followed by a list, and the steps under the first method
 *   heading (its list's items, or its paragraphs up to the next heading); either may be empty.
 */
export function headingFallback(
  parse5: Parse5,
  document: HtmlDocument,
): { readonly ingredientLines: string[]; readonly steps: ExtractedStep[] } {
  const elements = [...elementsOf(document)];
  const after = (start: number, wantParagraphs: boolean): string[] => {
    const heading = elements[start];
    const paragraphs: string[] = [];
    for (let index = start + 1; index < elements.length; index += 1) {
      const element = elements[index];
      if (element === undefined || (heading !== undefined && within(element, heading))) continue;
      if (headingText(element) !== null) break;
      if (element.tagName === "ul" || element.tagName === "ol") {
        return element.childNodes
          .filter((child): child is HtmlElement => "tagName" in child && child.tagName === "li")
          .map((item) => cleanLine(parse5, parse5.serialize(item)));
      }
      if (wantParagraphs && element.tagName === "p") {
        paragraphs.push(cleanLine(parse5, parse5.serialize(element)));
      }
    }
    return paragraphs;
  };
  let ingredientLines: string[] = [];
  let steps: string[] = [];
  elements.forEach((element, index) => {
    const text = headingText(element);
    if (text === null) return;
    if (ingredientLines.length === 0 && INGREDIENTS.test(text)) {
      ingredientLines = after(index, false);
    } else if (steps.length === 0 && METHOD.test(text)) steps = after(index, true);
  });
  return {
    ingredientLines: ingredientLines
      .filter((line) => line !== "")
      .map((line) => line.slice(0, LIMITS.ingredientLength))
      .slice(0, LIMITS.ingredientLines),
    steps: steps
      .filter((step) => step !== "")
      .map((step) => ({ text: step.slice(0, LIMITS.stepLength) }))
      .slice(0, LIMITS.steps),
  };
}
