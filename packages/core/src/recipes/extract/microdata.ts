// microdata.ts: a page's recipe in microdata, for sites that mark it up with itemprop rather than JSON-LD: schema.org
// Recipe over http or https, or Google's retired data-vocabulary.org Recipe.

// Items are read by the WHATWG algorithm and turned into the same shape as a JSON-LD node, so one set of normalizers
// serves both (docs/integrations/recipe-sites.md).

import { attrOf, elementsOf, type HtmlDocument, type HtmlElement, type Parse5 } from "./html";
import type { JsonNode } from "./jsonld";

/** How deep nested items are followed (a recipe's steps are one level down; more is never a recipe's). */
const MAX_DEPTH = 4;

/** Property names older markup used, and the schema.org names they mean. */
const LEGACY: Readonly<Record<string, string>> = {
  ingredients: "recipeIngredient",
  ingredient: "recipeIngredient",
  instructions: "recipeInstructions",
  yield: "recipeYield",
  photo: "image",
};

/** Properties with one value; the first wins when a page repeats one. */
const SINGLE = new Set([
  "name",
  "headline",
  "description",
  "prepTime",
  "cookTime",
  "totalTime",
  "thumbnailUrl",
  "url",
]);

/** Elements whose value is a URL, and the attribute holding it (WHATWG microdata, "property value"). */
const URL_ATTRIBUTE: Readonly<Record<string, string>> = {
  audio: "src",
  embed: "src",
  iframe: "src",
  img: "src",
  source: "src",
  track: "src",
  video: "src",
  a: "href",
  area: "href",
  link: "href",
  object: "data",
};

/**
 * A space-separated attribute's tokens, each once.
 *
 * @param value - The attribute.
 * @returns The tokens.
 */
function tokens(value: string | null): string[] {
  return [...new Set((value ?? "").split(/\s+/).filter((token) => token !== ""))];
}

/**
 * A type or property name without its vocabulary: `https://schema.org/Recipe` → `Recipe`.
 *
 * @param name - The name.
 * @returns Its last segment.
 */
function shortName(name: string): string {
  return name.replace(/^.*[/#]/, "");
}

/**
 * Whether an item type is a recipe: schema.org's over http or https, or data-vocabulary.org's.
 *
 * @param type - An itemtype token.
 * @returns True for a recipe.
 */
function isRecipeType(type: string): boolean {
  return /^https?:\/\/(?:www\.)?(?:schema\.org|data-vocabulary\.org)\/Recipe\/?$/i.test(type);
}

/**
 * An item's property elements, by the WHATWG algorithm: the root's children and the elements its `itemref` names,
 * walked down, never into a nested item (whose properties are its own), each once, in tree order.
 *
 * @param root - The item's element.
 * @param byId - The document's elements by id, for `itemref`.
 * @param order - Each element's position in the document, for tree order.
 * @returns The elements with `itemprop`.
 */
function crawl(
  root: HtmlElement,
  byId: ReadonlyMap<string, HtmlElement>,
  order: ReadonlyMap<HtmlElement, number>,
): HtmlElement[] {
  const results: HtmlElement[] = [];
  const memory = new Set<HtmlElement>([root]);
  const children = (element: HtmlElement) =>
    element.childNodes.filter((child): child is HtmlElement => "tagName" in child);
  const pending: HtmlElement[] = [...children(root)];
  for (const id of tokens(attrOf(root, "itemref"))) {
    const referenced = byId.get(id);
    if (referenced !== undefined) pending.push(referenced);
  }
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    if (memory.has(current)) continue;
    memory.add(current);
    if (attrOf(current, "itemscope") === null) pending.push(...children(current));
    if (tokens(attrOf(current, "itemprop")).length > 0) results.push(current);
  }
  return results.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/**
 * The largest candidate in a `srcset`, by its width or density descriptor.
 *
 * @param srcset - The attribute.
 * @returns Its address, or null for an empty set.
 */
function largestCandidate(srcset: string | null): string | null {
  let best: { url: string; size: number } | null = null;
  for (const candidate of (srcset ?? "").split(/,\s+/)) {
    const [url, descriptor] = candidate.trim().split(/\s+/);
    if (url === undefined || url === "") continue;
    const size = Number.parseFloat(descriptor ?? "1");
    if (best === null || (Number.isFinite(size) && size > best.size)) {
      best = { url, size: Number.isFinite(size) ? size : 1 };
    }
  }
  return best?.url ?? null;
}

/**
 * An image element's addresses, best first. Pages that load images lazily keep the real address in `srcset`,
 * `data-srcset`, `data-lazy-src`, or `data-src`, and a placeholder in `src`.
 *
 * @param element - The element.
 * @returns Its addresses, as written; a `data:` placeholder left out.
 */
function imageSources(element: HtmlElement): string[] {
  const found = [
    largestCandidate(attrOf(element, "srcset")),
    largestCandidate(attrOf(element, "data-srcset")),
    largestCandidate(attrOf(element, "data-lazy-srcset")),
    attrOf(element, "data-lazy-src"),
    attrOf(element, "data-src"),
    attrOf(element, "src") ?? attrOf(element, "content") ?? attrOf(element, "href"),
  ];
  return [
    ...new Set(
      found.filter(
        (url): url is string => url !== null && url.trim() !== "" && !url.startsWith("data:"),
      ),
    ),
  ];
}

/**
 * A recipe's steps from its instructions element: a step per `li`, else per `p`, else the element's text, which
 * the normalizer splits into lines.
 *
 * @param parse5 - The loaded parser.
 * @param element - The instructions element.
 * @returns The steps' HTML.
 */
function instructionValues(parse5: Parse5, element: HtmlElement): string[] {
  const inside = [...elementsOf(element)];
  for (const tag of ["li", "p"]) {
    const parts = inside.filter((child) => child.tagName === tag);
    if (parts.length > 0) return parts.map((part) => parse5.serialize(part));
  }
  return [parse5.serialize(element)];
}

/**
 * One property element's value, as the WHATWG algorithm gives it, with three recipe-specific readings: an image's
 * best address (lazy loading), instructions split into steps, and an ingredient that is an item (data-vocabulary.org's
 * RecipeIngredient) read as its text. Text values stay HTML here, for the normalizers to clean.
 *
 * @param parse5 - The loaded parser.
 * @param name - The property's schema.org name.
 * @param element - The element.
 * @param nested - Converts a nested item.
 * @returns The value: text, a list of steps or addresses, or a nested node.
 */
function valueOf(
  parse5: Parse5,
  name: string,
  element: HtmlElement,
  nested: (element: HtmlElement) => JsonNode,
): unknown {
  const scoped = attrOf(element, "itemscope") !== null;
  if (scoped && name === "recipeIngredient") return parse5.serialize(element);
  if (scoped) return nested(element);
  if (name === "image") return imageSources(element);
  if (element.tagName === "meta") return attrOf(element, "content") ?? "";
  if (name === "recipeInstructions") return instructionValues(parse5, element);
  const urlAttribute = URL_ATTRIBUTE[element.tagName];
  if (urlAttribute !== undefined) return attrOf(element, urlAttribute) ?? "";
  if (element.tagName === "data" || element.tagName === "meter") {
    return attrOf(element, "value") ?? "";
  }
  if (element.tagName === "time") return attrOf(element, "datetime") ?? parse5.serialize(element);
  return parse5.serialize(element);
}

/**
 * An item as a JSON-LD-shaped node: `@type` from its item types, each property under its schema.org name (legacy names
 * mapped), single-valued properties keeping their first value, the rest as lists.
 *
 * @param parse5 - The loaded parser.
 * @param root - The item's element.
 * @param context - The document's ids and order.
 * @param context.byId - The document's elements by id, for `itemref`.
 * @param context.order - Each element's position, for tree order.
 * @param depth - How deep this item is nested.
 * @returns The node.
 */
function toNode(
  parse5: Parse5,
  root: HtmlElement,
  context: { byId: ReadonlyMap<string, HtmlElement>; order: ReadonlyMap<HtmlElement, number> },
  depth: number,
): JsonNode {
  const node: Record<string, unknown> = {
    "@type": tokens(attrOf(root, "itemtype")).map(shortName),
  };
  const nested = (element: HtmlElement): JsonNode =>
    depth >= MAX_DEPTH ? { "@type": [] } : toNode(parse5, element, context, depth + 1);
  const lists = new Map<string, unknown[]>();
  for (const element of crawl(root, context.byId, context.order)) {
    for (const raw of tokens(attrOf(element, "itemprop"))) {
      const name = LEGACY[shortName(raw)] ?? shortName(raw);
      const value = valueOf(parse5, name, element, nested);
      const list = lists.get(name) ?? [];
      // Images and split instructions are lists already.
      if (Array.isArray(value) && (name === "image" || name === "recipeInstructions")) {
        list.push(...(value as unknown[]));
      } else list.push(value);
      lists.set(name, list);
    }
  }
  for (const [name, values] of lists) {
    node[name] = SINGLE.has(name) || values.length === 1 ? values[0] : values;
  }
  return node;
}

/**
 * The recipes a page marks up in microdata, as JSON-LD-shaped nodes, in document order.
 *
 * @param parse5 - The loaded parser.
 * @param document - The parsed page.
 * @returns The recipe nodes; none when the page has no microdata recipe.
 */
export function microdataRecipes(parse5: Parse5, document: HtmlDocument): JsonNode[] {
  const byId = new Map<string, HtmlElement>();
  const order = new Map<HtmlElement, number>();
  const roots: HtmlElement[] = [];
  for (const element of elementsOf(document)) {
    order.set(element, order.size);
    const id = attrOf(element, "id");
    if (id !== null && !byId.has(id)) byId.set(id, element);
    if (
      attrOf(element, "itemscope") !== null &&
      tokens(attrOf(element, "itemtype")).some(isRecipeType)
    ) {
      roots.push(element);
    }
  }
  return roots.map((root) => toNode(parse5, root, { byId, order }, 0));
}
