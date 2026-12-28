// jsonld.ts: finding the Recipe in a page's JSON-LD.

// Sites get JSON-LD wrong in a handful of recurring ways, so a block that doesn't parse is repaired (never evaluated)
// and parsed again; nodes are gathered from wherever schema.org lets them nest, `@id` references are followed one
// level, and of several recipes the page's own is chosen.

/** A JSON-LD node: an object, its values not yet trusted. */
export type JsonNode = Readonly<Record<string, unknown>>;

/**
 * Whether a value is a JSON object (not an array).
 *
 * @param value - Anything.
 * @returns True for an object.
 */
export function isNode(value: unknown): value is JsonNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The comment and CDATA wrappers pages put around a script's JSON, outermost first. */
const LEADING = [/^<!--/, /^\/\*\s*<!\[CDATA\[\s*\*\//, /^\/\/\s*<!\[CDATA\[/, /^<!\[CDATA\[/];
const TRAILING = [/-->$/, /\/\*\s*\]\]>\s*\*\/$/, /\/\/\s*\]\]>$/, /\]\]>$/];

/**
 * A script's text without a byte-order mark or the comment and CDATA wrappers around it.
 *
 * @param text - The script's text.
 * @returns The JSON inside.
 */
function unwrap(text: string): string {
  let body = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).trim();
  for (let changed = true; changed;) {
    changed = false;
    for (const pattern of LEADING) {
      const next = body.replace(pattern, "").trim();
      if (next !== body) [body, changed] = [next, true];
    }
    for (const pattern of TRAILING) {
      const next = body.replace(pattern, "").trim();
      if (next !== body) [body, changed] = [next, true];
    }
  }
  return body;
}

/**
 * Repairs the JSON mistakes sites make, in one pass that tracks strings: raw control characters inside strings
 * (escaped), trailing commas before `}` or `]` (dropped), and several top-level values one after another (made an
 * array).
 *
 * @param text - JSON that didn't parse.
 * @returns The repaired text.
 */
export function repairJson(text: string): string {
  const out: string[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let values = 0;
  const startValue = () => {
    if (depth === 0) {
      if (values > 0) out.push(",");
      values += 1;
    }
  };
  for (const character of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      else if (character < " ") {
        const code = character.charCodeAt(0);
        out.push(
          character === "\n"
            ? "\\n"
            : character === "\r"
              ? "\\r"
              : character === "\t"
                ? "\\t"
                : `\\u${code.toString(16).padStart(4, "0")}`,
        );
        continue;
      }
      out.push(character);
      continue;
    }
    if (character === '"') {
      startValue();
      inString = true;
    } else if (character === "{" || character === "[") {
      startValue();
      depth += 1;
    } else if (character === "}" || character === "]") {
      depth = Math.max(0, depth - 1);
      // A trailing comma: walk back over whitespace (not a regex over the whole output, which would be quadratic).
      let back = out.length - 1;
      while (back >= 0 && /\s/.test(out[back] ?? "")) back -= 1;
      if (out[back] === ",") out.splice(back, 1);
    }
    out.push(character);
  }
  const joined = out.join("");
  return values > 1 ? `[${joined}]` : joined;
}

/**
 * A JSON-LD script's value, repaired when it doesn't parse as written.
 *
 * @param text - The script's text.
 * @returns The value, or undefined when even the repaired text isn't JSON.
 */
export function parseJsonLd(text: string): unknown {
  const body = unwrap(text);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    try {
      return JSON.parse(repairJson(body)) as unknown;
    } catch {
      return undefined;
    }
  }
}

/** Properties a node can nest further nodes under: a graph, a page's main entity, a list's items, a part. */
const NESTING = [
  "@graph",
  "mainEntity",
  "mainEntityOfPage",
  "itemListElement",
  "hasPart",
  "item",
] as const;

/** How deep nodes are looked for; real pages nest three or four levels. */
const MAX_DEPTH = 12;

/**
 * Every node in the parsed blocks, in document order: the blocks themselves, and whatever `@graph`, `mainEntity`,
 * `mainEntityOfPage`, `itemListElement`, `hasPart`, or a list item's `item` hold.
 *
 * @param blocks - The parsed JSON-LD blocks.
 * @returns The nodes, each once.
 */
export function collectNodes(blocks: readonly unknown[]): JsonNode[] {
  const found: JsonNode[] = [];
  const seen = new Set<JsonNode>();
  const visit = (value: unknown, depth: number) => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (!isNode(value) || seen.has(value)) return;
    seen.add(value);
    found.push(value);
    for (const key of NESTING) visit(value[key], depth + 1);
  };
  visit(blocks, 0);
  return found;
}

/**
 * Whether a node has a type, whether `@type` is a string or an array, prefixed (`schema:Recipe`,
 * `https://schema.org/Recipe`) or not, in any case.
 *
 * @param node - The node.
 * @param type - The schema.org type, such as "Recipe".
 * @returns True when one of its types is it.
 */
export function hasType(node: JsonNode, type: string): boolean {
  const types = node["@type"];
  const wanted = type.toLowerCase();
  return (Array.isArray(types) ? types : [types]).some(
    (value) =>
      typeof value === "string" &&
      value
        .replace(/^.*[/#:]/, "")
        .trim()
        .toLowerCase() === wanted,
  );
}

/** Follows a node's `@id` references. */
export type Deref = (value: unknown) => unknown;

/**
 * A resolver for `@id` references: a value that is only a reference (`{"@id": …}`, perhaps with a `@type`) becomes
 * the node of that id, one level deep, so a cycle of references can't loop. Of several nodes with one id, the one
 * with the most properties wins, since the others are usually references to it.
 *
 * @param nodes - Every node on the page.
 * @returns The resolver; anything that isn't a reference to a known node comes back unchanged.
 */
export function referenceResolver(nodes: readonly JsonNode[]): Deref {
  const byId = new Map<string, JsonNode>();
  for (const node of nodes) {
    const id = node["@id"];
    if (typeof id !== "string") continue;
    const known = byId.get(id);
    if (known === undefined || Object.keys(node).length > Object.keys(known).length) {
      byId.set(id, node);
    }
  }
  return (value) => {
    if (!isNode(value) || typeof value["@id"] !== "string") return value;
    const onlyReference = Object.keys(value).every((key) => key === "@id" || key === "@type");
    return onlyReference ? (byId.get(value["@id"]) ?? value) : value;
  };
}

/**
 * A URL in a form two addresses for one page share: no scheme, fragment, or trailing slash; the host lowercase.
 *
 * @param url - An absolute URL.
 * @returns The key, or null for something that isn't one.
 */
function pageKey(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    return `${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * Whether a recipe has ingredients.
 *
 * @param recipe - The recipe node.
 * @returns True when it lists any.
 */
function hasIngredients(recipe: JsonNode): boolean {
  const ingredients = recipe.recipeIngredient ?? recipe.ingredients;
  return Array.isArray(ingredients)
    ? ingredients.length > 0
    : typeof ingredients === "string" && ingredients.trim() !== "";
}

/**
 * The page's own recipe, when it holds several (a recipe and the ones linked under it): the one whose `url`, `@id`,
 * or `mainEntityOfPage` is the page's address, then the first with ingredients, then the first.
 *
 * @param recipes - The Recipe nodes, in document order; at least one.
 * @param pageUrls - The page's addresses: where it was fetched from, and its canonical link.
 * @param deref - Follows `@id` references.
 * @returns The recipe.
 * @throws Error when given no recipes.
 */
export function chooseRecipe(
  recipes: readonly JsonNode[],
  pageUrls: readonly string[],
  deref: Deref,
): JsonNode {
  const wanted = new Set(pageUrls.map(pageKey).filter((key) => key !== null));
  const addresses = (recipe: JsonNode): unknown[] => {
    const page = deref(recipe.mainEntityOfPage);
    return [recipe.url, recipe["@id"], isNode(page) ? (page["@id"] ?? page.url) : page];
  };
  const own = recipes.find((recipe) =>
    addresses(recipe).some((url) => wanted.has(pageKey(url) ?? "")),
  );
  const first = recipes[0];
  if (first === undefined) throw new Error("chooseRecipe needs a recipe.");
  return own ?? recipes.find(hasIngredients) ?? first;
}
