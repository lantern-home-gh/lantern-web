// duplicate-checks.ts: when the duplicate products finder runs, and what adults do with the pairs it leaves open: the
// check's state, the pairs for the Products page, merging one or keeping it apart, and Find duplicates.

// LST-11 and AI-7 (docs/decisions/1111-duplicate-rules.md, 1102-duplicate-products.md). The worker runs the check
// every night over every product, and every 15 minutes over the products made since it last finished, with or
// without AI; with a provider set it sends nothing when no product is new.

import { aisleSchema, nowInstant, type ProductPair } from "@app/shared";
import type { AiDependencies } from "../ai/provider";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, NotFoundError, UnavailableError, ValidationFailedError } from "../errors";
import { sendJob } from "../jobs/queue";
import { householdToday } from "../meals/history";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { findDuplicateProducts, productUses, type DuplicateRun } from "./duplicates";
import { lockProducts, mergeProductIn } from "./products";
import { findSplitProducts } from "./split-checks";
import { judgeSplitNames } from "./split-judge";

/** The queue of the check over every product: nightly, and from Find duplicates. */
export const DUPLICATES_QUEUE = "find-product-duplicates";

/** The queue of the check over the products made since the last one finished. */
export const NEW_PRODUCTS_QUEUE = "check-new-products";

/** Find duplicates five times an hour per person, as a provider that charges by the token would want. */
export const findLimiter = new AttemptLimiter(5, 3600);

/** What a merge that keeps deadlocking with other edits fails with. */
const RETRY = "Someone else changed the products just now; try again.";

/**
 * Runs the finders, the rules and then the AI while a provider is set, and keeps the check's state: when it finished,
 * or the provider's error when it failed.
 *
 * @param db - The database client.
 * @param deps - The provider's dependencies, and `full`: every product, or only those made since the last check
 *   finished (all of them before the first).
 * @returns What the run did, the names that are several things first (LST-12), the names and pairs sent to the AI
 *   counted together; nothing, and nothing sent, when no product is new.
 * @throws UnavailableError with the provider's code when it fails, after recording the code; the duplicates' rules
 *   still run when it fails over the names.
 *
 * Side effects: as {@link findSplitProducts}, {@link judgeSplitNames}, and {@link findDuplicateProducts}; writes
 *   `duplicate_check`.
 */
export async function checkForDuplicates(
  db: Db,
  deps: AiDependencies & { readonly full?: boolean } = {},
): Promise<DuplicateRun & { readonly split: number }> {
  const started = fromInstant(nowInstant());
  const state = await db.duplicateCheck.findUnique({ where: { singleton: true } });
  let onlyWith: string[] | undefined;
  if (deps.full !== true && state?.checkedAt != null) {
    const made = await db.product.findMany({
      where: { deletedAt: null, createdAt: { gt: state.checkedAt } },
      select: { id: true },
    });
    if (made.length === 0) return { judged: 0, merged: 0, flagged: 0, split: 0 };
    onlyWith = made.map((product) => product.id);
  }
  const record = (data: { checkedAt?: Date; errorCode: string | null }) =>
    db.duplicateCheck.upsert({
      where: { singleton: true },
      create: { singleton: true, attemptedAt: started, ...data },
      update: { attemptedAt: started, ...data },
    });
  try {
    // Names that are several things first, so their parts are the products the duplicates look at (LST-12), and the
    // AI isn't asked whether "salt" and "salt and pepper" are one thing.
    const splits = await findSplitProducts(db, { onlyWith });
    let judging = { judged: 0, split: 0 };
    let failure: UnavailableError | null = null;
    try {
      judging = await judgeSplitNames(db, { ...deps, onlyWith });
    } catch (error) {
      // NOTE: a failing provider mustn't stop the duplicates' rules, which run with or without AI; its error is
      // recorded once they have.
      if (!(error instanceof UnavailableError)) throw error;
      failure = error;
    }
    const run = await findDuplicateProducts(db, { ...deps, onlyWith });
    if (failure !== null) throw failure;
    await record({ checkedAt: started, errorCode: null });
    return {
      ...run,
      judged: run.judged + judging.judged,
      split: splits.split + judging.split,
      flagged: run.flagged + splits.flagged,
    };
  } catch (error) {
    if (error instanceof UnavailableError) await record({ errorCode: error.code ?? "unavailable" });
    throw error;
  }
}

/**
 * The pairs the rules or the AI found close and nobody has decided yet, both products still live, the newest first, each with how
 * many items and recipe lines name each product.
 *
 * @param db - The database client.
 * @param principal - Anyone who reads the household's records (`records.read`).
 * @returns The pairs.
 * @throws ForbiddenError for the contributor.
 */
export async function listDuplicatePairs(db: Db, principal: Principal): Promise<ProductPair[]> {
  authorize(principal, "records.read");
  const pairs = await db.productPair.findMany({
    where: { status: "open", product: { deletedAt: null }, other: { deletedAt: null } },
    include: { product: true, other: true },
    orderBy: { id: "desc" },
  });
  return Promise.all(
    pairs.map(async (pair) => {
      // A stored category the aisles no longer have reads as none, as on the product itself.
      const side = async (product: typeof pair.product) => ({
        id: product.id,
        name: product.name,
        category: aisleSchema.safeParse(product.category).data ?? null,
        uses: await productUses(db, product.id),
      });
      return {
        id: pair.id,
        products: [await side(pair.product), await side(pair.other)],
      } satisfies ProductPair;
    }),
  );
}

/**
 * Decides a pair the AI found close: merges it into the product chosen, as an adult's merge is, or keeps the two
 * apart for good, so the AI never offers or merges them again. Only while the pair is still open: a run may have
 * merged it, or another adult decided it, since the page showed it.
 *
 * Concurrency: a merge locks the two products and then the pair's row, as the run's own merges do
 * (findDuplicateProducts), so the two can't deadlock; Not the same takes only the row. Each updates the row only while
 * it's open, which Postgres checks again once a run holding it commits.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param id - The pair.
 * @param decision - `{ into }`, one of the pair's products, or `not_same`.
 * @throws ForbiddenError; NotFoundError for a pair not waiting, or a product gone; ValidationFailedError
 *   `not_in_pair` for a product outside the pair; ConflictError `retry` after repeated deadlocks.
 *
 * Side effects: writes `product_pair`, and merges as {@link mergeProductIn}; publishes a `product` notice.
 */
export async function decideDuplicatePair(
  db: Db,
  principal: Principal,
  id: string,
  decision: { readonly into: string } | "not_same",
): Promise<void> {
  authorize(principal, "activities.write");
  const pair = await db.productPair.findUnique({ where: { id } });
  if (pair?.status !== "open") throw new NotFoundError("There is no such pair waiting.");
  const decidedById =
    principal.kind === "user" || principal.kind === "device-elevated" ? principal.memberId : null;
  const decided = { decidedById, decidedAt: fromInstant(nowInstant()) };
  const gone = () => new NotFoundError("There is no such pair waiting.");
  if (decision === "not_same") {
    await db.$transaction(async (tx) => {
      const open = await tx.productPair.updateMany({
        where: { id, status: "open" },
        data: { status: "not_same", ...decided },
      });
      if (open.count === 0) throw gone();
      await publishChange(tx, ["product"], [pair.productId, pair.otherId]);
    });
    return;
  }
  const { into } = decision;
  if (into !== pair.productId && into !== pair.otherId) {
    throw new ValidationFailedError("Merge into one of the pair's two products.", "not_in_pair");
  }
  const go = into === pair.productId ? pair.otherId : pair.productId;
  const today = await householdToday(db);
  await readCommitted(db, RETRY, async (tx) => {
    await lockProducts(tx, go, into);
    const open = await tx.productPair.updateMany({
      where: { id, status: "open" },
      data: { status: "merged", ...decided },
    });
    if (open.count === 0) throw gone();
    await mergeProductIn(tx, principal, go, into, today);
  });
}

/**
 * Find duplicates: queues a check over every product, which the worker runs, with or without AI (LST-11).
 *
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param deps - The limiter and the queue's send; tests replace them.
 * @param deps.limiter - Five an hour per person by default ({@link findLimiter}).
 * @param deps.send - The queue's send; `sendJob` by default.
 * @throws ForbiddenError; ConflictError `too_many_checks` past five an hour.
 *
 * Side effects: queues a `find-product-duplicates` job.
 */
export async function requestDuplicateCheck(
  principal: Principal,
  deps: {
    readonly limiter?: AttemptLimiter;
    readonly send?: (queue: string, data: object) => Promise<unknown>;
  } = {},
): Promise<void> {
  authorize(principal, "activities.write");
  const key = principal.kind === "user" ? `user:${principal.userId}` : `other:${principal.kind}`;
  if (!(deps.limiter ?? findLimiter).allow(key, nowInstant())) {
    throw new ConflictError(
      "That's a lot of looking for one hour. Try again later.",
      "too_many_checks",
    );
  }
  await (deps.send ?? sendJob)(DUPLICATES_QUEUE, {});
}
