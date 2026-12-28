// split-judge.ts: the AI's look at the names the rules only proposed splitting, each sent with its proposed parts: the
// sure ones split or kept whole, the rest left under Possibly two things for an adult.

// AI-7 and LST-12 (docs/decisions/1145-split-rules.md). Only the names and their parts are sent, never a category or
// anything else. Each name goes once: whatever the model answers, its row becomes the AI's, so a name it can't settle
// waits for an adult rather than being asked about again, and a name an adult kept whole (`kept`) is never sent.

import { productKey } from "@app/shared";
import * as z from "zod";
import { storedLlmClient, type AiDependencies } from "../ai/provider";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { readCommitted } from "../db/transaction";
import { NotFoundError, UnavailableError } from "../errors";
import type { LlmClient } from "../integrations/llm/client";
import { lockItemLists, lockProducts } from "./products";
import { splitProductIn } from "./splits";

/** The names judged in one run, at most; the rest wait for the next. */
export const MAX_NAMES = 300;

/** The names sent in one request. */
const BATCH = 50;

/** What a split that keeps deadlocking with other edits fails with; the next run tries the name again. */
const RETRY = "Someone else changed the products just now; try again.";

/** What one look did. */
export interface SplitJudging {
  /** Names sent to the provider; none without one. */
  readonly judged: number;
  /** Names it was sure are several things, split. */
  readonly split: number;
  /** Names it was sure are one thing, kept whole. */
  readonly kept: number;
}

/** A name waiting under Possibly two things, as the AI sees it. */
interface Waiting {
  readonly id: string;
  /** The name's key, which its product's name must still have. */
  readonly key: string;
  readonly productId: string;
  readonly name: string;
  readonly parts: readonly string[];
  readonly joiner: "and" | "or";
}

/** The provider's answer: a verdict for each numbered name. */
const verdictsSchema = z.object({
  verdicts: z.array(
    z.object({
      name: z.number().int(),
      verdict: z.enum(["several", "one", "unsure"]),
    }),
  ),
});

type Verdict = z.infer<typeof verdictsSchema>["verdicts"][number]["verdict"];

/**
 * The instructions for judging names, which name nothing but the products.
 *
 * @returns The system prompt.
 */
export function splitNamesPrompt(): string {
  return [
    "You tidy a family's list of the things it buys. Each numbered line is a product name, then, after the arrow,",
    "the separate things it might name. For each name, answer:",
    '- "several" only when it names separate things a shopper buys apart ("salt and pepper", "butter or',
    '  margarine").',
    '- "one" when it names one thing: a dish, a flavour, or a product sold as one ("chicken and dumplings",',
    '  "sweet and sour sauce").',
    '- "unsure" otherwise.',
    "When unsure between several and one, answer unsure.",
  ].join("\n");
}

/**
 * Asks the provider about one batch of names; an answer out of shape is asked for again once, as AI-3 says.
 *
 * @param client - The provider's client.
 * @param names - The batch.
 * @returns Each name's verdict, by its index in the batch; a name the answer leaves out has none, and is asked about
 *   in the next run.
 * @throws UnavailableError with the provider's code when it fails.
 */
async function judge(client: LlmClient, names: readonly Waiting[]): Promise<Map<number, Verdict>> {
  const request = {
    system: splitNamesPrompt(),
    text: names
      .map((name, index) => `${String(index + 1)}. ${name.name} → ${name.parts.join(" | ")}`)
      .join("\n"),
    schema: verdictsSchema,
    name: "split_names",
  };
  let answer: z.infer<typeof verdictsSchema>;
  try {
    answer = await client.complete(request);
  } catch (error) {
    if (!(error instanceof UnavailableError && error.code === "ai_bad_response")) throw error;
    answer = await client.complete(request);
  }
  const verdicts = new Map<number, Verdict>();
  for (const { name, verdict } of answer.verdicts) {
    if (name >= 1 && name <= names.length && !verdicts.has(name - 1)) {
      verdicts.set(name - 1, verdict);
    }
  }
  return verdicts;
}

/**
 * Splits a name the AI is sure is several things into its proposed parts, recorded as the AI's, unless an adult
 * decided it meanwhile or its product went.
 *
 * Concurrency: the product's lists and then the product are locked before the name's row, the order an adult's Split
 * and a rename take them in, so they can't deadlock; an adult's Keep as one waits on the row and then finds it no
 * longer open, and a rename that committed first has deleted the row or left the product a name the row isn't for.
 *
 * @param db - The database client.
 * @param name - The name.
 * @returns Whether it was split.
 * @throws Error when the split keeps conflicting with other edits; the next run tries again.
 *
 * Side effects: as {@link splitProductIn}.
 */
async function splitAsAi(db: Db, name: Waiting): Promise<boolean> {
  try {
    return await readCommitted(db, RETRY, async (tx) => {
      await lockItemLists(tx, name.productId);
      const product = (await lockProducts(tx, name.productId)).get(name.productId);
      if (product === undefined) return false;
      const open = await tx.productSplit.updateMany({
        where: { id: name.id, status: "open", key: productKey(product.name) },
        data: { judge: "ai" },
      });
      if (open.count === 0) return false;
      await splitProductIn(tx, "ai", name.productId, name);
      return true;
    });
  } catch (error) {
    // An adult merged or deleted the product meanwhile.
    if (error instanceof NotFoundError) return false;
    throw error;
  }
}

/**
 * Keeps the AI's verdict on a name it didn't split: one thing takes it off the list for good, unsure leaves it for an
 * adult; either way it isn't sent again.
 *
 * @param db - The database client.
 * @param name - The name.
 * @param verdict - One thing, or unsure.
 * @returns Whether the name was still open, so the verdict was kept.
 *
 * Side effects: writes `product_split`; publishes a `product` notice for a name kept whole, which the page drops.
 */
async function keepVerdict(db: Db, name: Waiting, verdict: "one" | "unsure"): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const open = await tx.productSplit.updateMany({
      where: { id: name.id, status: "open" },
      data: verdict === "one" ? { status: "kept", judge: "ai" } : { judge: "ai" },
    });
    if (open.count === 0) return false;
    if (verdict === "one") await publishChange(tx, ["product"], [name.productId]);
    return true;
  });
}

/**
 * Asks the AI about the names under Possibly two things that only the rules have judged (AI-7, LST-12), while a
 * provider is set. A name it's sure is several things is split into the parts the rules proposed, recorded as the
 * AI's in the audit log; one it's sure is one thing is kept whole, off the list; one it can't settle stays for an
 * adult. With the provider at None nothing is sent.
 *
 * Network calls: while a provider is set, one or two completions per batch of 50 names.
 *
 * @param db - The database client.
 * @param deps - The provider's dependencies, and the products to look at (`onlyWith`), all by default.
 * @returns What it did.
 * @throws UnavailableError with the provider's code when it fails; the names judged before the failure keep their
 *   verdicts.
 *
 * Side effects: writes `product_split`; splits as {@link splitProductIn}; publishes a `product` notice for each name
 *   kept whole.
 */
export async function judgeSplitNames(
  db: Db,
  deps: AiDependencies & { readonly onlyWith?: readonly string[] } = {},
): Promise<SplitJudging> {
  const client = await storedLlmClient(db, deps);
  if (client === null) return { judged: 0, split: 0, kept: 0 };
  const only = deps.onlyWith === undefined ? {} : { productId: { in: [...deps.onlyWith] } };
  const rows = await db.productSplit.findMany({
    where: { status: "open", judge: "rules", product: { deletedAt: null }, ...only },
    include: { product: { select: { name: true } } },
    orderBy: { id: "asc" },
    take: MAX_NAMES,
  });
  // A row for a name its product no longer has (renamed before renames deleted them) isn't sent.
  const names = rows.flatMap((row): Waiting[] =>
    row.product === null || row.productId === null || productKey(row.product.name) !== row.key
      ? []
      : [{ ...row, productId: row.productId, name: row.product.name }],
  );
  let split = 0;
  let kept = 0;
  for (let start = 0; start < names.length; start += BATCH) {
    const batch = names.slice(start, start + BATCH);
    for (const [index, verdict] of await judge(client, batch)) {
      const name = batch[index];
      if (name === undefined) continue;
      if (verdict === "several") {
        if (await splitAsAi(db, name)) split += 1;
      } else if ((await keepVerdict(db, name, verdict)) && verdict === "one") {
        kept += 1;
      }
    }
  }
  return { judged: names.length, split, kept };
}
