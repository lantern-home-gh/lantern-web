// line-links.ts: pointing recipes' ingredient lines at other products when a product is merged, deleted, or split,
// whether a line names it alone or among several.

import { MAX_SPLIT_PARTS } from "@app/shared";
import type { Prisma } from "../generated/prisma/client";
import type { Tx } from "../db";

/** A stored line as the recipe's JSON holds it; only its product fields are read, and the rest is kept as it is. */
export type StoredLine = Record<string, unknown>;

/**
 * A line with one product replaced by others, or by none. A line left naming one product loses `productIds` and
 * `either`; one naming several keeps its own `either`, or, naming one before, takes the split's.
 *
 * @param line - The line as stored.
 * @param from - The product replaced.
 * @param to - The products in its place, in order, or null for none (the line keeps its own text).
 * @param either - For a line that comes to name several: whether they're a choice ("butter or margarine").
 * @returns The line, unchanged when it doesn't name `from`.
 */
export function relinkedLine(
  line: StoredLine,
  from: string,
  to: readonly string[] | null,
  either = false,
): StoredLine {
  const one = typeof line.productId === "string" ? line.productId : null;
  const several = Array.isArray(line.productIds)
    ? line.productIds.filter((id): id is string => typeof id === "string")
    : null;
  const products = several ?? (one === null ? [] : [one]);
  if (!products.includes(from)) return line;
  // A merge can make two of a line's products one ("salt and sea salt"), so each stays once.
  const next = [...new Set(products.flatMap((id) => (id === from ? (to ?? []) : [id])))].slice(
    0,
    MAX_SPLIT_PARTS,
  );
  const relinked: StoredLine = { ...line, productId: next[0] ?? null };
  delete relinked.productIds;
  delete relinked.either;
  if (next.length < 2) return relinked;
  return {
    ...relinked,
    productIds: next,
    either: several === null ? either : line.either === true,
  };
}

/**
 * Points every recipe line naming a product at others, or at none, deleted recipes too, so no line names a product
 * that is gone. Concurrency: run after the product is locked, so a save that held it for share has committed and this
 * read, at read committed, sees its lines; each recipe is locked as it's read, and a save waiting on the product then
 * finds it gone and links what its name finds.
 *
 * @param tx - The transaction, holding the product's lock.
 * @param from - The product the lines name now.
 * @param to - The products they name afterwards, or null for none.
 * @param either - For lines that come to name several: whether they're a choice.
 * @returns The recipes changed.
 *
 * Side effects: writes `recipe`.
 */
export async function relinkLines(
  tx: Tx,
  from: string,
  to: readonly string[] | null,
  either = false,
): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string; ingredients: unknown }[]>`
    SELECT "id", "ingredients" FROM "recipe"
    WHERE "ingredients" @> ${JSON.stringify([{ productId: from }])}::jsonb
      OR jsonb_path_exists("ingredients", '$[*].productIds[*] ? (@ == $id)', jsonb_build_object('id', ${from}::text))
    ORDER BY "id" FOR UPDATE`;
  for (const row of rows) {
    const lines: unknown[] = Array.isArray(row.ingredients) ? row.ingredients : [];
    const relinked = lines.map((line) =>
      typeof line === "object" && line !== null && !Array.isArray(line)
        ? relinkedLine(line as StoredLine, from, to, either)
        : line,
    );
    await tx.recipe.update({
      where: { id: row.id },
      data: { ingredients: relinked as Prisma.InputJsonValue[] },
    });
  }
  return rows.map((row) => row.id);
}
