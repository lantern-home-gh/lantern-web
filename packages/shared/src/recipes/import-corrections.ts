// import-corrections.ts: what an import from a link read beside what was saved, worked out the same way on the server
// and in the editor: whether the title changed, and the ingredient lines and steps added, removed, or moved.

// FB-5 (docs/decisions/2025-import-corrections.md). Lines are compared as text, ignoring case and spacing, each line
// matched once, so an edited line counts as one removed and one added. A line that went from one list to the other is
// moved rather than removed and added: that's the reader taking an ingredient for a step or the other way round.
import * as z from "zod";

/**
 * What an import read, as the server keeps it: the title, the lines with their section headings, servings, and a
 * photo, within the recipe box's own limits, so what was read compares whole with what was saved. Section headings
 * add a line each, so the lists may run a little past the box's 200.
 */
export const importReadSchema = z.object({
  title: z.string().max(200).nullable(),
  ingredientLines: z.array(z.string().max(500)).max(400),
  steps: z.array(z.string().max(5000)).max(400),
  /** Null when the page didn't say, and the recipe took the box's usual 4. */
  servings: z.int().min(1).max(100).nullable(),
  photo: z.boolean(),
});

export type ImportRead = z.infer<typeof importReadSchema>;

/** How the first save differed from what was read. */
export const importCountsSchema = z.object({
  titleChanged: z.boolean(),
  ingredientsAdded: z.int().min(0),
  ingredientsRemoved: z.int().min(0),
  stepsAdded: z.int().min(0),
  stepsRemoved: z.int().min(0),
  /** Lines read as ingredients that were saved as steps. */
  movedToSteps: z.int().min(0),
  /** Lines read as steps that were saved as ingredients. */
  movedToIngredients: z.int().min(0),
});

export type ImportCounts = z.infer<typeof importCountsSchema>;

/** The parts compared: the title and the lines, headings included. */
export interface ImportedText {
  readonly title: string | null;
  readonly ingredientLines: readonly string[];
  readonly steps: readonly string[];
}

/**
 * Lines with their section headings between them, as the editor's textareas show them: a heading ending in a colon
 * before the first line of each section.
 *
 * @param lines - Ingredients or steps, in order, each with its section if it has one.
 * @param textOf - A line's own text.
 * @returns The lines.
 */
export function sectionedLines<Line extends { readonly section?: string | null }>(
  lines: readonly Line[],
  textOf: (line: Line) => string,
): string[] {
  const out: string[] = [];
  let section: string | null = null;
  for (const line of lines) {
    const next = line.section ?? null;
    if (next !== null && next !== section) out.push(`${next}:`);
    if (next !== null) section = next;
    out.push(textOf(line));
  }
  return out;
}

/**
 * A line as compared: lower case, spaces collapsed, trimmed.
 *
 * @param line - The line.
 * @returns Its key.
 */
function keyOf(line: string): string {
  // "For the sauce :" and "For the sauce:" are one heading.
  return line.toLowerCase().replace(/\s+/gu, " ").replace(/ :/gu, ":").trim();
}

/**
 * A list's lines as counts by key, blank lines left out.
 *
 * @param lines - The lines.
 * @returns Each key with how many times it appears.
 */
function bag(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const key = keyOf(line);
    if (key !== "") counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Takes what two bags share out of both, each line once.
 *
 * @param a - One bag, changed in place.
 * @param b - The other, changed in place.
 * @returns How many lines they shared.
 */
function takeShared(a: Map<string, number>, b: Map<string, number>): number {
  let shared = 0;
  for (const [key, count] of a) {
    const taken = Math.min(count, b.get(key) ?? 0);
    if (taken === 0) continue;
    shared += taken;
    a.set(key, count - taken);
    b.set(key, (b.get(key) ?? 0) - taken);
  }
  return shared;
}

/**
 * The lines left in a bag.
 *
 * @param counts - The bag.
 * @returns How many.
 */
function size(counts: Map<string, number>): number {
  let total = 0;
  for (const count of counts.values()) total += count;
  return total;
}

/**
 * How what was saved differs from what an import read. Lines kept in their list are matched first, then lines that
 * moved from one list to the other; what's left was removed from what was read or added to what was saved.
 *
 * @param read - What the import read.
 * @param saved - What was saved.
 * @returns The counts.
 */
export function importCounts(read: ImportedText, saved: ImportedText): ImportCounts {
  const readIngredients = bag(read.ingredientLines);
  const readSteps = bag(read.steps);
  const savedIngredients = bag(saved.ingredientLines);
  const savedSteps = bag(saved.steps);
  takeShared(readIngredients, savedIngredients);
  takeShared(readSteps, savedSteps);
  const movedToSteps = takeShared(readIngredients, savedSteps);
  const movedToIngredients = takeShared(readSteps, savedIngredients);
  return {
    titleChanged: keyOf(read.title ?? "") !== keyOf(saved.title ?? ""),
    ingredientsAdded: size(savedIngredients),
    ingredientsRemoved: size(readIngredients),
    stepsAdded: size(savedSteps),
    stepsRemoved: size(readSteps),
    movedToSteps,
    movedToIngredients,
  };
}

/**
 * Whether a save corrected what was read: its title, or any line.
 *
 * @param counts - How the save differed.
 * @returns True for a correction.
 */
export function isCorrection(counts: ImportCounts): boolean {
  return (
    counts.titleChanged ||
    counts.ingredientsAdded +
      counts.ingredientsRemoved +
      counts.stepsAdded +
      counts.stepsRemoved +
      counts.movedToSteps +
      counts.movedToIngredients >
      0
  );
}
