// proportions-draft.ts: a merchant's category proportions as their editor holds them, pure: rows of a category and a
// percentage as typed, checked to add up to 100% in categories of one kind, and turned into basis points.

// BUD-9 (#1830, docs/decisions/1826-merchants.md, "The model"). Percentages take two decimals, so a three-way split's
// 33.33% is exact in basis points.

/** One row: a category, and its percentage as typed. */
export interface ProportionRow {
  /** Steady across edits, for the row's key. */
  readonly key: string;
  readonly categoryId: string;
  readonly percent: string;
}

/** What stops the rows from being sent. */
export type ProportionsDraftProblem = "category" | "percent" | "repeated" | "mixed_kinds" | "total";

/**
 * A percentage as typed, with a comma or a point, in basis points.
 *
 * @param text - The field.
 * @returns Its basis points, or null when it isn't a number above 0 and up to 100 with at most two decimals.
 */
export function basisPoints(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return null;
  const points = Math.round(Number(trimmed) * 100);
  return points > 0 && points <= 10_000 ? points : null;
}

/**
 * The rows for a merchant's proportions, largest first.
 *
 * @param parts - The proportions, in basis points.
 * @returns The rows.
 */
export function rowsOf(
  parts: readonly { readonly categoryId: string; readonly share: number }[],
): ProportionRow[] {
  return parts.map((part, index) => ({
    key: `row-${String(index)}`,
    categoryId: part.categoryId,
    percent: String(part.share / 100),
  }));
}

/**
 * What's wrong with the rows, if anything: no rows is fine (the merchant only groups); otherwise every row a category
 * and a percentage, each category once, all of one kind, adding up to 100%.
 *
 * @param rows - The rows.
 * @param kindOf - Each category's kind.
 * @returns The first problem, or null.
 */
export function proportionsProblem(
  rows: readonly ProportionRow[],
  kindOf: (categoryId: string) => string | undefined,
): ProportionsDraftProblem | null {
  if (rows.length === 0) return null;
  if (rows.some((row) => row.categoryId === "")) return "category";
  if (rows.some((row) => basisPoints(row.percent) === null)) return "percent";
  if (new Set(rows.map((row) => row.categoryId)).size !== rows.length) return "repeated";
  if (new Set(rows.map((row) => kindOf(row.categoryId))).size !== 1) return "mixed_kinds";
  return totalOf(rows) === 10_000 ? null : "total";
}

/**
 * The rows' total, in basis points, counting the percentages that read.
 *
 * @param rows - The rows.
 * @returns The total.
 */
export function totalOf(rows: readonly ProportionRow[]): number {
  return rows.reduce((sum, row) => sum + (basisPoints(row.percent) ?? 0), 0);
}

/**
 * The proportions the rows send, for rows without a problem.
 *
 * @param rows - The rows.
 * @returns Each category's basis points.
 */
export function partsOfRows(
  rows: readonly ProportionRow[],
): { categoryId: string; share: number }[] {
  return rows.map((row) => ({ categoryId: row.categoryId, share: basisPoints(row.percent) ?? 0 }));
}

/**
 * Proportions in words, largest first: "80% Groceries · 20% Shopping", or one category's name alone.
 *
 * @param parts - The proportions.
 * @param nameOf - A category's name.
 * @param locale - The household's locale.
 * @returns The words, empty for none.
 */
export function proportionsText(
  parts: readonly { readonly categoryId: string; readonly share: number }[],
  nameOf: (categoryId: string) => string,
  locale: string,
): string {
  const [only, ...more] = parts;
  if (only === undefined) return "";
  if (more.length === 0) return nameOf(only.categoryId);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 });
  return [...parts]
    .sort((a, b) => b.share - a.share)
    .map((part) => `${percent.format(part.share / 10_000)} ${nameOf(part.categoryId)}`)
    .join(" · ");
}
