// editor.ts: the recipe editor's model: its fields as typed, a recipe turned into them, the checks before saving, and
// what it sends: a new recipe whole, or a change as only the fields that changed.

import { readHeading, type Recipe, type RecipeStep, type RecipeUpdate } from "@app/shared";

/** The editor's fields as typed. Numbers stay text, so a half-typed one is kept as it is until saving. */
export interface RecipeDraft {
  readonly title: string;
  readonly sourceUrl: string;
  readonly servings: string;
  readonly prepMinutes: string;
  readonly cookMinutes: string;
  readonly totalMinutes: string;
  /** One ingredient per line; a line ending in ":" starts a section ("For the sauce:"). */
  readonly ingredients: string;
  /** One step per line, with sections as for ingredients. */
  readonly steps: string;
  /** Separated by commas. */
  readonly tags: string;
  readonly notes: string;
  readonly favorite: boolean;
}

/** A new recipe's fields: four servings, as the server assumes, and nothing else. */
export const BLANK_DRAFT: RecipeDraft = {
  title: "",
  sourceUrl: "",
  servings: "4",
  prepMinutes: "",
  cookMinutes: "",
  totalMinutes: "",
  ingredients: "",
  steps: "",
  tags: "",
  notes: "",
  favorite: false,
};

/** A field the editor checks, and why it can't be saved. */
export type RecipeProblems = Partial<
  Record<
    "title" | "sourceUrl" | "servings" | "prepMinutes" | "cookMinutes" | "totalMinutes" | "tags",
    "required" | "invalid"
  >
>;

/** The most tags a recipe takes, and their longest, as the API allows. */
const TAG_LIMITS = { count: 8, length: 30 } as const;

/**
 * Lines with their section headings between them, as the textareas show them.
 *
 * @param lines - Ingredients or steps, in order.
 * @param textOf - A line's own text.
 * @returns The text, one line each.
 */
function withHeadings<Line extends { readonly section?: string | null }>(
  lines: readonly Line[],
  textOf: (line: Line) => string,
): string {
  const out: string[] = [];
  let section: string | null = null;
  for (const line of lines) {
    const next = line.section ?? null;
    // NOTE: a line without a section after a section's lines can't be written this way (a heading lasts until the
    // next), so it joins that section. The server's own parsing never makes one; an import's steps might.
    if (next !== null && next !== section) out.push(`${next}:`);
    if (next !== null) section = next;
    out.push(textOf(line));
  }
  return out.join("\n");
}

/**
 * A recipe as the editor starts from it.
 *
 * @param recipe - The recipe.
 * @returns Its fields as text.
 */
export function draftOf(recipe: Recipe): RecipeDraft {
  const minutes = (value: number | null) => (value === null ? "" : String(value));
  return {
    title: recipe.title,
    sourceUrl: recipe.sourceUrl ?? "",
    servings: String(recipe.servings),
    prepMinutes: minutes(recipe.prepMinutes),
    cookMinutes: minutes(recipe.cookMinutes),
    totalMinutes: minutes(recipe.totalMinutes),
    ingredients: withHeadings(recipe.ingredients, (ingredient) => ingredient.text),
    steps: withHeadings(recipe.steps, (step) => step.text),
    tags: recipe.tags.join(", "),
    notes: recipe.notes ?? "",
    favorite: recipe.favorite,
  };
}

/**
 * The fields a page without recipe data leaves for typing the rest in: its title, the link, and any lines and steps
 * found under its headings (an import's `no_recipe` answer).
 *
 * @param page - What the import found.
 * @param page.title - The page's title, if it had one.
 * @param page.sourceUrl - The link.
 * @param page.ingredientLines - Lines found under an ingredients heading.
 * @param page.steps - Steps found under a method heading.
 * @param page.notes - A video's caption, for the notes.
 * @returns A new recipe's fields, filled in from them.
 */
export function draftFromPage(page: {
  readonly title: string | null;
  readonly sourceUrl: string;
  readonly ingredientLines: readonly string[];
  readonly steps: readonly RecipeStep[];
  readonly notes?: string;
}): RecipeDraft {
  return {
    ...BLANK_DRAFT,
    title: page.title ?? "",
    sourceUrl: page.sourceUrl,
    ingredients: page.ingredientLines.join("\n"),
    steps: withHeadings(page.steps, (step) => step.text),
    notes: page.notes ?? "",
  };
}

/**
 * The ingredient lines the API parses: the textarea's lines that aren't blank, headings included.
 *
 * @param text - The ingredients field.
 * @returns The lines, trimmed.
 */
export function ingredientLinesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**
 * The steps in the steps field: one per line that isn't blank, a heading setting the section of the steps after it.
 *
 * @param text - The steps field.
 * @returns The steps.
 */
export function parseSteps(text: string): RecipeStep[] {
  let section: string | null = null;
  const steps: RecipeStep[] = [];
  for (const line of ingredientLinesOf(text)) {
    const heading = readHeading(line);
    if (heading !== null) section = heading;
    else steps.push(section === null ? { text: line } : { text: line, section });
  }
  return steps;
}

/**
 * The tags in the tags field, as the server keeps them: lowercase, each once.
 *
 * @param text - The tags field.
 * @returns The tags.
 */
export function tagsOf(text: string): string[] {
  return [
    ...new Set(
      text
        .split(",")
        .map((tag) => tag.trim().toLocaleLowerCase())
        .filter((tag) => tag !== ""),
    ),
  ];
}

/**
 * A whole number in a field, or null for an empty one, or undefined for one that isn't a whole number in range.
 *
 * @param text - The field.
 * @param min - The smallest allowed.
 * @param max - The largest allowed.
 * @returns The number, null, or undefined.
 */
function wholeNumber(text: string, min: number, max: number): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return value >= min && value <= max ? value : undefined;
}

/**
 * Whether text is a web link, as the API takes one: http or https.
 *
 * @param text - The link field, trimmed.
 * @returns Whether it parses as one.
 */
function isLink(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * What stops the draft being saved; empty when nothing does.
 *
 * @param draft - The fields.
 * @returns The problems, by field.
 */
export function problemsOf(draft: RecipeDraft): RecipeProblems {
  const problems: RecipeProblems = {};
  if (draft.title.trim() === "") problems.title = "required";
  else if (draft.title.trim().length > 200) problems.title = "invalid";
  const link = draft.sourceUrl.trim();
  if (link !== "" && !isLink(link)) problems.sourceUrl = "invalid";
  const servings = wholeNumber(draft.servings, 1, 100);
  if (servings === null) problems.servings = "required";
  else if (servings === undefined) problems.servings = "invalid";
  for (const field of ["prepMinutes", "cookMinutes", "totalMinutes"] as const) {
    if (wholeNumber(draft[field], 0, 10_080) === undefined) problems[field] = "invalid";
  }
  const tags = tagsOf(draft.tags);
  if (tags.length > TAG_LIMITS.count || tags.some((tag) => tag.length > TAG_LIMITS.length)) {
    problems.tags = "invalid";
  }
  return problems;
}

/**
 * Every field the API takes from the editor, from a draft that has no problems.
 *
 * @param draft - The fields.
 * @returns The fields as the API takes them.
 */
function fieldsOf(draft: RecipeDraft) {
  const link = draft.sourceUrl.trim();
  return {
    title: draft.title.trim(),
    sourceUrl: link === "" ? null : link,
    servings: wholeNumber(draft.servings, 1, 100) ?? 4,
    prepMinutes: wholeNumber(draft.prepMinutes, 0, 10_080) ?? null,
    cookMinutes: wholeNumber(draft.cookMinutes, 0, 10_080) ?? null,
    totalMinutes: wholeNumber(draft.totalMinutes, 0, 10_080) ?? null,
    ingredientLines: ingredientLinesOf(draft.ingredients),
    steps: parseSteps(draft.steps),
    tags: tagsOf(draft.tags),
    notes: draft.notes.trim() === "" ? null : draft.notes.trim(),
    favorite: draft.favorite,
  };
}

/**
 * The body of a new recipe (POST /recipes), with the id the browser chose for it.
 *
 * @param draft - The fields, with no problems.
 * @param id - A UUIDv7.
 * @param photoId - The cover photo uploaded in the editor, if any (POST /recipes/photos).
 * @returns The body.
 */
export function newRecipeBody(draft: RecipeDraft, id: string, photoId: string | null = null) {
  return { id, ...fieldsOf(draft), ...(photoId === null ? {} : { photoId }) };
}

/**
 * A change to a recipe (PATCH /recipes/:id): only the fields that differ from it, so a save never overwrites what
 * someone else changed meanwhile in a field this person didn't touch.
 *
 * @param recipe - The recipe as the editor opened it, not as it is now, so a field changed elsewhere since isn't
 *   sent back.
 * @param draft - The fields, with no problems.
 * @param photoId - The cover photo the editor shows now: the recipe's own, one uploaded in its place, or null once
 *   removed.
 * @returns The change; empty when nothing changed.
 */
export function patchBody(
  recipe: Recipe,
  draft: RecipeDraft,
  photoId: string | null,
): RecipeUpdate {
  const next = fieldsOf(draft);
  const before = fieldsOf(draftOf(recipe));
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    // Arrays and step objects compare by their JSON, which keeps their order.
    if (JSON.stringify(next[key]) !== JSON.stringify(before[key])) patch[key] = next[key];
  }
  if (photoId !== (recipe.photo?.id ?? null)) patch.photoId = photoId;
  return patch;
}
