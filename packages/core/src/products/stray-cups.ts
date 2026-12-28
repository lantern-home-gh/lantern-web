// stray-cups.ts: a repair for products and recipe lines named with a stray "c.", which the ingredient parser left on
// a name before it read "c." as a cup ("4 c. chicken broth" made a product named "c. chicken broth", #1330).

import { parseIngredientLine, productKey, type Ingredient } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { readIngredients } from "../db/recipes";
import { readCommitted } from "../db/transaction";
import { householdToday } from "../meals/history";
import { claimKey, liveOwner, mergeProductIn } from "./products";

/** A leading "c" or "c." and a space: the cup the parser didn't know, then the name. */
const STRAY_CUP = /^c\.?\s+(?=\S)/iu;

const RETRY = "Someone else changed the products just now; the next start tries again.";

/** What one run of {@link repairStrayCups} changed. */
export interface StrayCupRepair {
  /** Products merged into the product the rest of their name already was. */
  readonly merged: number;
  /** Products renamed to the rest of their name, which no other product had. */
  readonly renamed: number;
  /** Recipes whose lines were read again, now with their cups. */
  readonly recipes: number;
}

/**
 * Repairs what the parser's old reading of "c." left behind. Each live product whose name begins with the stray "c."
 * is merged into the product the rest of its name already is, as Lantern's own merge (LST-11), or renamed to it when
 * there is none; recipe lines still read with the "c." in their name are read again, keeping their products, which
 * the merges have already moved. It runs when the worker starts: once nothing matches it changes nothing, so a run
 * cut short is finished by the next start.
 *
 * NOTE: a name of a real thing starting with a lone "c" and a space would be renamed too; none is likely among the
 * things a family buys, and the old name keeps finding the product, since a rename keeps its keys.
 *
 * @param db - The database client.
 * @returns What it changed.
 * @throws Errors from the database; each product and recipe is repaired in a transaction of its own.
 *
 * Side effects: writes `product`, `product_key`, `list_item`, `recipe`, and `audit_log` (`product.update` and
 * `product.merge` as the `system` actor); publishes `product`, `list_item`, and `recipe` notices.
 */
export async function repairStrayCups(db: Db): Promise<StrayCupRepair> {
  let merged = 0;
  let renamed = 0;
  let recipes = 0;
  const strays = (
    await db.product.findMany({
      where: { deletedAt: null, name: { startsWith: "c", mode: "insensitive" } },
      select: { id: true, name: true },
    })
  ).filter((product) => STRAY_CUP.test(product.name));
  if (strays.length > 0) {
    const today = await householdToday(db);
    for (const stray of strays) {
      const name = stray.name.replace(STRAY_CUP, "");
      const key = productKey(name);
      if (key === "") continue;
      const outcome = await readCommitted(db, RETRY, async (tx) => {
        // Locked for update, as a merge locks it, so an adult's edit of the same product waits for this one.
        const owner = await liveOwner(tx, key, "update");
        if (owner !== null && owner !== stray.id) {
          await mergeProductIn(tx, "system", stray.id, owner, today);
          return "merged" as const;
        }
        // A deleted product's key isn't free until the purge frees it; the stray keeps its name until then.
        if (!(await claimKey(tx, key, stray.id))) return null;
        await tx.product.update({ where: { id: stray.id }, data: { name } });
        await recordAudit(tx, {
          principal: "system",
          action: "product.update",
          entity: "product",
          entityId: stray.id,
          diff: { before: { name: stray.name }, after: { name } },
        });
        await publishChange(tx, ["product", "list_item"], [stray.id]);
        return "renamed" as const;
      });
      if (outcome === "merged") merged += 1;
      if (outcome === "renamed") renamed += 1;
    }
  }
  const candidates = await db.recipe.findMany({
    where: { deletedAt: null },
    select: { id: true, ingredients: true },
  });
  for (const candidate of candidates) {
    if (!readIngredients(candidate).some(strayLine)) continue;
    const changed = await db.$transaction(async (tx) => {
      // Read again under the row's lock, so a save of the recipe meanwhile isn't overwritten.
      await tx.$queryRaw`SELECT 1 FROM "recipe" WHERE "id" = ${candidate.id}::uuid FOR UPDATE`;
      const row = await tx.recipe.findUnique({
        where: { id: candidate.id },
        select: { id: true, ingredients: true, deletedAt: true },
      });
      if (row?.deletedAt !== null) return false;
      const lines = readIngredients(row);
      if (!lines.some(strayLine)) return false;
      await tx.recipe.update({
        where: { id: row.id },
        data: { ingredients: lines.map(readAgain) },
      });
      await publishChange(tx, ["recipe"], [row.id]);
      return true;
    });
    if (changed) recipes += 1;
  }
  return { merged, renamed, recipes };
}

/**
 * Whether a recipe line was read with the stray "c." in its name: no unit, a name starting with it, and a text the
 * parser now reads as cups.
 *
 * @param line - The stored line.
 * @returns True for a line to read again.
 */
function strayLine(line: Ingredient): boolean {
  return (
    line.unit === null &&
    STRAY_CUP.test(line.name) &&
    parseIngredientLine(line.text, line.section).unit === "cup"
  );
}

/**
 * A line read again from its text, keeping the products it names (moved by the merges already) and its choice.
 *
 * @param line - The stored line.
 * @returns The line as the parser reads it now, or the line unchanged when it isn't a stray one.
 */
function readAgain(line: Ingredient): Ingredient {
  if (!strayLine(line)) return line;
  const read = parseIngredientLine(line.text, line.section);
  return {
    ...read,
    productId: line.productId,
    ...(line.productIds === undefined ? {} : { productIds: line.productIds }),
    ...(line.either === undefined ? {} : { either: line.either }),
  };
}
