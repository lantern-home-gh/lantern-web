// split-checks.ts: finding products whose names are several things, splitting the sure ones, and what adults do with
// the rest: the Products page's Possibly two things, Split, and Keep as one.

// Runs with the duplicates check, before it (duplicate-checks.ts): nightly over every product and from Find
// duplicates, and every 15 minutes over the products made since the last check, so a name only a part of a household's
// lines used to make whole is split as the rules learn its parts (docs/decisions/1145-split-rules.md). While a provider
// is set, the AI then looks at the names the rules only proposed (split-judge.ts).

import { aisleSchema, nowInstant, productKey, splitName, type ProductSplit } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { NotFoundError } from "../errors";
import { authorize } from "../permissions";
import { actingMemberId, type Principal } from "../principal";
import { productUses } from "./duplicates";
import { lockItemLists, lockProducts } from "./products";
import { splitProductIn } from "./splits";

/** What a split that keeps deadlocking with other edits fails with; the next check tries again. */
const RETRY = "Someone else changed the products just now; try again.";

/** What one look did. */
export interface SplitRun {
  /** Products split into their parts. */
  readonly split: number;
  /** Names newly listed under Possibly two things. */
  readonly flagged: number;
}

/**
 * Looks for products whose names are several things (LST-12). A name already split splits again wherever it turned up
 * since; one kept whole is left; otherwise the rules read it, the household's product names counting as known. A sure
 * name is split at once, recorded as Lantern's; one they only propose is listed for an adult, with its parts.
 *
 * @param db - The database client.
 * @param options - The products to look at (`onlyWith`), every live one by default.
 * @param options.onlyWith - Only these products.
 * @returns What it did.
 * @throws Error when a split keeps conflicting with other edits; the next check tries again.
 *
 * Side effects: splits as {@link splitProductIn}; writes `product_split` and publishes a `product` notice for each
 * name listed.
 */
export async function findSplitProducts(
  db: Db,
  options: { readonly onlyWith?: readonly string[] } = {},
): Promise<SplitRun> {
  const only = options.onlyWith === undefined ? {} : { id: { in: [...options.onlyWith] } };
  const [products, keys, verdicts] = await Promise.all([
    db.product.findMany({
      where: { deletedAt: null, ...only },
      select: { id: true, name: true },
      orderBy: { id: "asc" },
    }),
    db.productKey.findMany({ where: { product: { deletedAt: null } }, select: { key: true } }),
    db.productSplit.findMany(),
  ]);
  const known = new Set(keys.map((row) => row.key));
  const byKey = new Map(verdicts.map((row) => [row.key, row]));
  let split = 0;
  let flagged = 0;
  for (const product of products) {
    const key = productKey(product.name);
    const verdict = byKey.get(key);
    if (verdict?.status === "kept") continue;
    const read =
      verdict?.status === "split"
        ? { parts: verdict.parts, joiner: verdict.joiner, sure: true }
        : splitName(product.name, (candidate) => known.has(candidate));
    if (read === null) continue;
    if (read.sure) {
      try {
        await readCommitted(db, RETRY, (tx) => splitProductIn(tx, "system", product.id, read));
        split += 1;
      } catch (error) {
        // An adult merged or deleted it meanwhile.
        if (!(error instanceof NotFoundError)) throw error;
      }
      continue;
    }
    if (verdict?.productId === product.id) continue;
    await db.$transaction(async (tx) => {
      await tx.productSplit.upsert({
        where: { key },
        create: {
          key,
          productId: product.id,
          parts: [...read.parts],
          joiner: read.joiner,
          status: "open",
          judge: "rules",
        },
        // A name listed for a product that went, and turned up as another.
        update: { productId: product.id },
      });
      // The Products page lists it.
      await publishChange(tx, ["product"], [product.id]);
    });
    if (verdict === undefined) flagged += 1;
  }
  return { split, flagged };
}

/**
 * The names waiting under Possibly two things, their products still live, the newest first, each with how many items
 * and recipe lines name its product.
 *
 * @param db - The database client.
 * @param principal - Anyone who reads the household's records (`records.read`).
 * @returns The names.
 * @throws ForbiddenError for the contributor.
 */
export async function listProductSplits(db: Db, principal: Principal): Promise<ProductSplit[]> {
  authorize(principal, "records.read");
  const rows = await db.productSplit.findMany({
    where: { status: "open", product: { deletedAt: null } },
    include: { product: true },
    orderBy: { id: "desc" },
  });
  // A proposal whose product was renamed since is for a name it no longer has; renames delete them, so this only
  // hides one left from before they did.
  const live = rows.flatMap((row) =>
    row.product === null || productKey(row.product.name) !== row.key
      ? []
      : [{ ...row, product: row.product }],
  );
  return Promise.all(
    live.map(async (row) => ({
      id: row.id,
      productId: row.product.id,
      name: row.product.name,
      // A stored category the aisles no longer have reads as none, as on the product itself.
      category: aisleSchema.safeParse(row.product.category).data ?? null,
      parts: row.parts,
      joiner: row.joiner,
      uses: await productUses(db, row.product.id),
    })),
  );
}

/**
 * Decides a name waiting under Possibly two things: splits its product into the parts listed, as Lantern's own splits
 * are but recorded as the adult's, or keeps it whole for good, so it's never offered or split again. Only while the
 * name is still open and still its product's name: the AI may have decided it since, and a rename makes the parts,
 * read from the old name, wrong for the product, and would record the verdict under the new name.
 *
 * Concurrency: a split locks the product's lists and then the product before the name's row, the order the AI's
 * splits and a rename take them in (split-judge.ts, updateProduct), so none of them can deadlock; each then updates
 * the row only while it's open, which Postgres checks again once the other commits.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param id - The name's row.
 * @param decision - `split` or `keep`.
 * @throws ForbiddenError; NotFoundError for a name not waiting, its product gone, or its product renamed since;
 *   ConflictError `retry` after repeated deadlocks.
 *
 * Side effects: splits as {@link splitProductIn}, or writes `product_split`; publishes a `product` notice.
 */
export async function decideProductSplit(
  db: Db,
  principal: Principal,
  id: string,
  decision: "split" | "keep",
): Promise<void> {
  authorize(principal, "activities.write");
  const row = await db.productSplit.findUnique({ where: { id } });
  if (row?.status !== "open" || row.productId === null) {
    throw new NotFoundError("There is no such name waiting.");
  }
  const { productId } = row;
  const gone = () => new NotFoundError("There is no such name waiting.");
  const decidedById = actingMemberId(principal);
  if (decision === "split") {
    await readCommitted(db, RETRY, async (tx) => {
      await lockItemLists(tx, productId);
      const product = (await lockProducts(tx, productId)).get(productId);
      if (product === undefined) throw gone();
      const open = await tx.productSplit.updateMany({
        where: { id, status: "open", key: productKey(product.name) },
        data: { decidedById },
      });
      if (open.count === 0) throw gone();
      await splitProductIn(tx, principal, productId, { parts: row.parts, joiner: row.joiner });
    });
    return;
  }
  await db.$transaction(async (tx) => {
    const product = await tx.product.findUnique({
      where: { id: productId },
      select: { name: true },
    });
    if (product === null) throw gone();
    // Only while still open, for the name the product still has: the AI may have split it since it was read
    // (split-judge.ts), and a rename deletes it.
    const open = await tx.productSplit.updateMany({
      where: { id, status: "open", key: productKey(product.name) },
      data: { status: "kept", decidedById, decidedAt: fromInstant(nowInstant()) },
    });
    if (open.count === 0) throw gone();
    await publishChange(tx, ["product"], [productId]);
  });
}
