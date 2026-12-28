// duplicates.ts: duplicate products: pairs of the household's products that may be one thing under two names, judged
// by Lantern's own rules and, while a provider is set, by the AI, the sure ones merged at once and the close ones kept.

// LST-11 and AI-7 (docs/decisions/1111-duplicate-rules.md, 1102-duplicate-products.md).

// The rules run every time, with or without AI (ruleVerdict in @app/shared). The AI then makes them better: it is
// sent the products' names and categories, nothing else, for the pairs the rules don't settle, found locally first so
// a household of hundreds of products costs a few small requests rather than every pair. Each verdict is kept with
// the two names it was given for and who gave it, so a pair is judged again only after a rename (or by the AI, once,
// after the rules), and a pair an adult kept apart is never judged, nor merged, again.

import {
  normalizeName,
  nowInstant,
  ruleName,
  ruleVerdictOf,
  withinTypoDistance,
} from "@app/shared";
import * as z from "zod";
import { storedLlmClient, type AiDependencies } from "../ai/provider";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { NotFoundError, UnavailableError } from "../errors";
import { householdToday } from "../meals/history";
import type { Principal } from "../principal";
import { lockProducts, mergeProductIn } from "./products";

/** The pairs judged in one run, at most; the rest wait for the next. */
export const MAX_PAIRS = 300;

/** The pairs sent in one request. */
const BATCH = 50;

/** How many pairs the finders compare before letting the worker's other work run. */
const YIELD_EVERY = 2000;

/** What a merge that keeps deadlocking with other edits fails with; the next run tries the pair again. */
const RETRY = "Someone else changed the products just now; try again.";

/** A product as the finder sees it. */
export interface Candidate {
  readonly id: string;
  readonly name: string;
  readonly category: string | null;
}

/** A pair to judge, the lower id first, as `product_pair` keeps it. */
export interface Pair {
  readonly product: Candidate;
  readonly other: Candidate;
}

/** A pair already judged: the names it was judged for, whether an adult kept it apart, and who judged it. */
export interface Judged {
  readonly productName: string;
  readonly otherName: string;
  readonly keptApart: boolean;
  readonly judge: "rules" | "ai";
}

/** What one run did. */
export interface DuplicateRun {
  /** Pairs sent to the provider; none without one. */
  readonly judged: number;
  /** Sure pairs merged. */
  readonly merged: number;
  /** Close pairs this run left open for the Products page, by the rules or the AI. */
  readonly flagged: number;
}

/** The provider's answer: a verdict for each numbered pair. */
const verdictsSchema = z.object({
  verdicts: z.array(
    z.object({
      pair: z.number().int(),
      verdict: z.enum(["same", "close", "different"]),
    }),
  ),
});

/** A name's comparison key and its words, read once for every pair it's in. */
interface KeyedName {
  readonly key: string;
  readonly words: ReadonlySet<string>;
}

/**
 * Reads a comparison key's words.
 *
 * @param key - A name's comparison key (`normalizeName`).
 * @returns The key with its words.
 */
function keyedName(key: string): KeyedName {
  return { key, words: new Set(key.split(" ").map(normalizeName)) };
}

/**
 * Whether two names may be one thing: the same words in another order ("tomatoes, crushed"), one's words all in the
 * other's ("parmesan" and "parmesan cheese"), or a typo apart ("tomatos"; one letter from five letters, two from
 * nine). The provider decides; this only keeps unlikely pairs from being sent.
 *
 * @param a - One name's comparison key (`normalizeName`).
 * @param b - The other's.
 * @returns Whether to ask.
 */
export function mayBeSame(a: string, b: string): boolean {
  return mayBeSameKeyed(keyedName(a), keyedName(b));
}

/**
 * {@link mayBeSame} for names already read.
 *
 * @param a - One name, read.
 * @param b - The other.
 * @returns Whether to ask.
 */
function mayBeSameKeyed(a: KeyedName, b: KeyedName): boolean {
  if (a.key === "" || b.key === "") return false;
  const [small, large] = a.words.size <= b.words.size ? [a.words, b.words] : [b.words, a.words];
  for (const word of small) {
    if (!large.has(word)) return withinTypoDistance(a.key, b.key);
  }
  return true;
}

/**
 * Lets the worker's other jobs and the event loop run between slices of a long comparison.
 *
 * @returns Once the loop has had a turn.
 */
async function yieldToLoop(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * The pairs to send the AI: those that may be one thing, not yet judged by it for these names (a close pair the rules
 * flagged goes once, so the AI can merge it or take it off the list), never one an adult kept apart, and, when
 * `onlyWith` is given, only those involving one of its products. At most {@link MAX_PAIRS}.
 *
 * Performance: every pair of a household's products is compared, so each name is read once up front and the loop
 * yields every {@link YIELD_EVERY} pairs, so a thousand products don't hold the worker's event loop.
 *
 * @param products - The household's live products.
 * @param judged - Pairs already judged, by `<lower id>:<higher id>`.
 * @param onlyWith - Products to look at, such as those added since the last run; all by default.
 * @returns The pairs, the lower id first in each.
 */
export async function candidatePairs(
  products: readonly Candidate[],
  judged: ReadonlyMap<string, Judged>,
  onlyWith?: ReadonlySet<string>,
): Promise<Pair[]> {
  const keyed = [...products]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((product) => ({ product, ...keyedName(normalizeName(product.name)) }));
  const pairs: Pair[] = [];
  let compared = 0;
  for (let i = 0; i < keyed.length; i += 1) {
    const first = keyed[i];
    if (first === undefined) continue;
    const { product } = first;
    for (let j = i + 1; j < keyed.length; j += 1) {
      const second = keyed[j];
      if (second === undefined) continue;
      if (pairs.length >= MAX_PAIRS) return pairs;
      compared += 1;
      if (compared % YIELD_EVERY === 0) await yieldToLoop();
      const other = second.product;
      if (onlyWith !== undefined && !onlyWith.has(product.id) && !onlyWith.has(other.id)) continue;
      const known = judged.get(`${product.id}:${other.id}`);
      if (known?.keptApart === true) continue;
      const sameNames = known?.productName === first.key && known.otherName === second.key;
      if (sameNames && known.judge === "ai") continue;
      if (sameNames || mayBeSameKeyed(first, second)) pairs.push({ product, other });
    }
  }
  return pairs;
}

/**
 * What the rules make of the household's products (LST-11): every sure pair, and every close pair not judged yet for
 * these names, so an AI's "different" isn't flagged again by the rules; never a pair an adult kept apart.
 *
 * Performance: as {@link candidatePairs}, each name is read for the rules once (`ruleName`), so a sure pair is one
 * comparison of their duplicate keys, and the loop yields every {@link YIELD_EVERY} pairs.
 *
 * @param products - The household's live products.
 * @param judged - Pairs already judged, by `<lower id>:<higher id>`.
 * @param onlyWith - Products to look at, such as those added since the last run; all by default.
 * @returns The pairs with their verdicts, the lower id first in each, sure pairs first.
 */
export async function rulePairs(
  products: readonly Candidate[],
  judged: ReadonlyMap<string, Judged>,
  onlyWith?: ReadonlySet<string>,
): Promise<{ readonly pair: Pair; readonly verdict: "same" | "close" }[]> {
  const read = [...products]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((product) => ({
      product,
      rule: ruleName(product.name),
      key: normalizeName(product.name),
    }));
  const found: { pair: Pair; verdict: "same" | "close" }[] = [];
  let compared = 0;
  for (let i = 0; i < read.length; i += 1) {
    const first = read[i];
    if (first === undefined) continue;
    const { product } = first;
    for (let j = i + 1; j < read.length; j += 1) {
      const second = read[j];
      if (second === undefined) continue;
      compared += 1;
      if (compared % YIELD_EVERY === 0) await yieldToLoop();
      const other = second.product;
      if (onlyWith !== undefined && !onlyWith.has(product.id) && !onlyWith.has(other.id)) continue;
      const known = judged.get(`${product.id}:${other.id}`);
      if (known?.keptApart === true) continue;
      const verdict = ruleVerdictOf(first.rule, second.rule);
      if (verdict === null) continue;
      const sameNames = known?.productName === first.key && known.otherName === second.key;
      if (verdict === "close" && sameNames) continue;
      found.push({ pair: { product, other }, verdict });
    }
  }
  return found.sort((a, b) => (a.verdict === b.verdict ? 0 : a.verdict === "same" ? -1 : 1));
}

/**
 * The instructions for judging pairs, which name nothing but the products.
 *
 * @returns The system prompt.
 */
export function duplicatesPrompt(): string {
  return [
    "You tidy a family's list of the things it buys. Each numbered line is a pair of product names, with their",
    "categories. For each pair, answer:",
    '- "same" only when both name exactly the same thing a shopper would buy, written differently: word order,',
    '  plural, spelling, or punctuation ("crushed tomatoes" and "tomatoes, crushed").',
    '- "close" when they might be the same thing or one might do for the other, but a shopper could mean them',
    '  apart ("parmesan" and "parmesan cheese", "spring onions" and "scallions").',
    '- "different" otherwise ("chicken" and "chicken stock").',
    "When unsure between same and close, answer close.",
  ].join("\n");
}

/**
 * Asks the provider about one batch of pairs; an answer out of shape is asked for again once, as AI-3 says.
 *
 * @param client - The provider's client.
 * @param pairs - The batch.
 * @returns Each pair's verdict, by its index in the batch; a pair the answer leaves out has none.
 * @throws UnavailableError with the provider's code when it fails.
 */
async function judge(
  client: NonNullable<Awaited<ReturnType<typeof storedLlmClient>>>,
  pairs: readonly Pair[],
): Promise<Map<number, "same" | "close" | "different">> {
  const named = (product: Candidate): string =>
    product.category === null ? product.name : `${product.name} (${product.category})`;
  const request = {
    system: duplicatesPrompt(),
    text: pairs
      .map((pair, index) => `${String(index + 1)}. ${named(pair.product)} | ${named(pair.other)}`)
      .join("\n"),
    schema: verdictsSchema,
    name: "duplicate_products",
  };
  let answer: z.infer<typeof verdictsSchema>;
  try {
    answer = await client.complete(request);
  } catch (error) {
    if (!(error instanceof UnavailableError && error.code === "ai_bad_response")) throw error;
    answer = await client.complete(request);
  }
  const verdicts = new Map<number, "same" | "close" | "different">();
  for (const { pair, verdict } of answer.verdicts) {
    if (pair >= 1 && pair <= pairs.length && !verdicts.has(pair - 1)) {
      verdicts.set(pair - 1, verdict);
    }
  }
  return verdicts;
}

/**
 * How much a product is used: its live items and the live recipe lines naming it. A sure pair keeps the product used
 * more, and the Products page shows both counts.
 *
 * @param db - The database client, or a transaction.
 * @param id - The product.
 * @returns The count.
 */
export async function productUses(db: Db | Tx, id: string): Promise<number> {
  const [items, lines] = await Promise.all([
    db.listItem.count({ where: { productId: id, deletedAt: null } }),
    db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS "count" FROM "recipe" r, jsonb_array_elements(r."ingredients") AS l(line)
      WHERE r."deleted_at" IS NULL
        AND (l.line ->> 'productId' = ${id} OR l.line -> 'productIds' ? ${id})`,
  ]);
  return items + Number(lines[0]?.count ?? 0);
}

/** What the run knows to decide which of a sure pair to keep. */
interface Merging {
  readonly db: Db;
  readonly created: ReadonlyMap<string, Date>;
  readonly today: Awaited<ReturnType<typeof householdToday>>;
}

/**
 * Locks a pair's row, when it has one, and says whether it was decided after the run read the pairs: kept apart or
 * merged by an adult on the Products page while the run went on (such as during a request to the provider). Such a
 * pair is left as it is, so the run never merges a pair an adult kept apart, which couldn't be undone, nor reopens it.
 *
 * Concurrency: the row is held `FOR UPDATE` until the transaction ends, so an adult's decision on it waits for the
 * run's write and then finds the pair no longer open (decideDuplicatePair updates only an open pair).
 *
 * @param tx - The transaction.
 * @param pair - The pair.
 * @returns Whether it's been decided.
 */
async function decidedMeanwhile(tx: Tx, pair: Pair): Promise<boolean> {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status"::text AS "status" FROM "product_pair"
    WHERE "product_id" = ${pair.product.id}::uuid AND "other_id" = ${pair.other.id}::uuid
    FOR UPDATE`;
  const status = rows[0]?.status;
  return status === "not_same" || status === "merged";
}

/**
 * Keeps a verdict that merges nothing: a close pair open for the Products page, or a different one done; unless an
 * adult decided the pair meanwhile ({@link decidedMeanwhile}).
 *
 * @param db - The database client.
 * @param pair - The pair.
 * @param verdict - Close or different.
 * @param by - Who judged it.
 * @returns Whether the verdict was kept: false for a pair an adult decided meanwhile.
 *
 * Side effects: writes `product_pair`; publishes a `product` notice for a close pair, which the page lists.
 */
async function keepVerdict(
  db: Db,
  pair: Pair,
  verdict: "close" | "different",
  by: "rules" | "ai",
): Promise<boolean> {
  const { product, other } = pair;
  const record = {
    productName: normalizeName(product.name),
    otherName: normalizeName(other.name),
    verdict,
    judge: by,
    status: verdict === "close" ? ("open" as const) : ("done" as const),
    decidedById: null,
    decidedAt: null,
  };
  return db.$transaction(async (tx) => {
    if (await decidedMeanwhile(tx, pair)) return false;
    await tx.productPair.upsert({
      where: { productId_otherId: { productId: product.id, otherId: other.id } },
      create: { productId: product.id, otherId: other.id, ...record },
      update: record,
    });
    // The Products page shows the pairs left open, and drops one the AI found different.
    await publishChange(tx, ["product"], [product.id, other.id]);
    return true;
  });
}

/**
 * Merges a sure pair into the product more items and recipe lines name (the older on a tie), as an adult's merge
 * would, and keeps the verdict; unless an adult decided the pair meanwhile ({@link decidedMeanwhile}).
 *
 * Concurrency: the two products are locked first, then the pair's row, the order an adult's merge of the pair takes
 * them in (decideDuplicatePair), so the two can't deadlock; an adult's Not the same takes only the row.
 *
 * @param merging - The database client, when each product was made, and the household's today.
 * @param pair - The pair.
 * @param by - Who judged it: the rules' merges are audited as Lantern's (`system`), the AI's as the AI's.
 * @returns The product merged away, or null when an earlier merge in this run, or an adult, had taken one of the two,
 *   or an adult kept the pair apart.
 * @throws Error when the merge keeps conflicting with other edits; the next run tries again.
 *
 * Side effects: as {@link mergeProductIn}; writes `product_pair`.
 */
async function mergePair(merging: Merging, pair: Pair, by: "rules" | "ai"): Promise<string | null> {
  const { db, created, today } = merging;
  const { product, other } = pair;
  const [used, otherUsed] = await Promise.all([
    productUses(db, product.id),
    productUses(db, other.id),
  ]);
  const older = (created.get(product.id) ?? 0) <= (created.get(other.id) ?? 0);
  const keep = used > otherUsed || (used === otherUsed && older) ? product : other;
  const go = keep === product ? other : product;
  const actor: Principal | "system" | "ai" = by === "rules" ? "system" : "ai";
  const decided = {
    productName: normalizeName(product.name),
    otherName: normalizeName(other.name),
    verdict: "same" as const,
    judge: by,
    status: "merged" as const,
    decidedById: null,
    decidedAt: fromInstant(nowInstant()),
  };
  try {
    return await readCommitted(db, RETRY, async (tx) => {
      await lockProducts(tx, product.id, other.id);
      if (await decidedMeanwhile(tx, pair)) return null;
      await mergeProductIn(tx, actor, go.id, keep.id, today);
      await tx.productPair.upsert({
        where: { productId_otherId: { productId: product.id, otherId: other.id } },
        create: { productId: product.id, otherId: other.id, ...decided },
        update: decided,
      });
      return go.id;
    });
  } catch (error) {
    // An earlier merge in this run, or an adult's merge or delete, took one of the two; the pair is moot.
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/**
 * Looks for duplicate products (LST-11, AI-7). Lantern's rules go first, with or without AI: a sure pair is merged at
 * once into the product more items and recipe lines name (the older on a tie), recorded as Lantern's in the audit log,
 * and a close pair is kept open for the Products page. Then, while a provider is set, the pairs the rules don't settle
 * go to it: a pair it is sure of is merged the same way, recorded as the AI's; a close one is kept open; a different
 * one is kept so it isn't asked about again, which takes a close pair the rules flagged off the list. With the
 * provider at None nothing is sent. A pair an adult merges or keeps apart while the run goes on is left as they
 * decided.
 *
 * Network calls: while a provider is set, one or two completions per batch of 50 pairs.
 *
 * @param db - The database client.
 * @param deps - The provider's dependencies, and the products to look at (all by default).
 * @returns What the run did.
 * @throws UnavailableError with the provider's code when it fails; the rules' work and the pairs judged before the
 *   failure keep their verdicts.
 *
 * Side effects: writes `product_pair`; merges as {@link mergeProductIn}; publishes a `product` notice for each pair
 *   kept without a merge.
 */
export async function findDuplicateProducts(
  db: Db,
  deps: AiDependencies & { readonly onlyWith?: readonly string[] } = {},
): Promise<DuplicateRun> {
  const [products, rows] = await Promise.all([
    db.product.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, category: true, createdAt: true },
    }),
    db.productPair.findMany({
      select: {
        productId: true,
        otherId: true,
        productName: true,
        otherName: true,
        status: true,
        judge: true,
      },
    }),
  ]);
  const judged = new Map<string, Judged>(
    rows.map((row) => [
      `${row.productId}:${row.otherId}`,
      {
        productName: row.productName,
        otherName: row.otherName,
        keptApart: row.status === "not_same",
        judge: row.judge,
      },
    ]),
  );
  const onlyWith = deps.onlyWith === undefined ? undefined : new Set(deps.onlyWith);
  const merging: Merging = {
    db,
    created: new Map(products.map((product) => [product.id, product.createdAt])),
    today: await householdToday(db),
  };
  const gone = new Set<string>();
  // What the AI is told was judged: the rules' flags from this run included, so it looks at those too.
  const after = new Map(judged);
  // The pairs this run left open, counted once though the rules flag a pair and the AI agrees.
  const open = new Set<string>();
  let merged = 0;
  for (const { pair, verdict } of await rulePairs(products, judged, onlyWith)) {
    if (gone.has(pair.product.id) || gone.has(pair.other.id)) continue;
    if (verdict === "close") {
      const kept = await keepVerdict(db, pair, "close", "rules");
      const key = `${pair.product.id}:${pair.other.id}`;
      // A pair an adult decided meanwhile goes no further: the AI isn't asked about it.
      after.set(key, {
        productName: normalizeName(pair.product.name),
        otherName: normalizeName(pair.other.name),
        keptApart: !kept,
        judge: "rules",
      });
      if (kept) open.add(key);
      continue;
    }
    const away = await mergePair(merging, pair, "rules");
    if (away !== null) {
      gone.add(away);
      merged += 1;
    }
  }
  const client = await storedLlmClient(db, deps);
  if (client === null) return { judged: 0, merged, flagged: open.size };
  const left = products.filter((product) => !gone.has(product.id));
  const pairs = await candidatePairs(left, after, onlyWith);
  for (let start = 0; start < pairs.length; start += BATCH) {
    const batch = pairs.slice(start, start + BATCH);
    const verdicts = await judge(client, batch);
    for (const [index, verdict] of verdicts) {
      const pair = batch[index];
      if (pair === undefined || gone.has(pair.product.id) || gone.has(pair.other.id)) continue;
      const key = `${pair.product.id}:${pair.other.id}`;
      open.delete(key);
      if (verdict !== "same") {
        if ((await keepVerdict(db, pair, verdict, "ai")) && verdict === "close") open.add(key);
        continue;
      }
      const away = await mergePair(merging, pair, "ai");
      if (away !== null) {
        gone.add(away);
        merged += 1;
      }
    }
  }
  return { judged: pairs.length, merged, flagged: open.size };
}
