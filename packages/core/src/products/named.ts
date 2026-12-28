// named.ts: the products a name links as it's saved: one, or one for each part of a name that is several things,
// split by its recorded verdict or by the rules when they're sure.

import { createHash } from "node:crypto";
import {
  categorize,
  commaList,
  parseIngredientLine,
  productKey,
  splitName,
  type Aisle,
  type SplitJoiner,
} from "@app/shared";
import type { Tx } from "../db";
import { findOrCreateProducts } from "./products";

/** A part of a name as written, with the product it found or made. */
export interface NamedPart {
  readonly text: string;
  readonly id: string;
}

/**
 * What a name links: its parts in order, one for a name that is one thing, each product once (the first part naming
 * it), and how they're joined, null for one thing.
 */
export interface NamedProducts {
  readonly parts: readonly NamedPart[];
  readonly joiner: SplitJoiner | null;
  /**
   * The list the parts were read from when it ran on into the line's note ("salt, pepper, and paprika", which the
   * parser reads as salt with the note "pepper, and paprika"), so the note was the list's rest; null otherwise.
   */
  readonly listed: string | null;
}

/** How a name splits as it's saved, with the list it was read from when that ran on into the note. */
interface SavedSplit {
  readonly parts: readonly string[];
  readonly joiner: SplitJoiner;
  readonly listed: string | null;
}

/** A name with a joining word the rules might split at; anything else is one thing without asking. */
const JOINING = /(?:^|\s)(?:and|or|&|and\/or)(?:\s|$)/i;

/**
 * How each name splits as it's saved: by the name's `product_split` row when it has been judged (split, or kept as
 * one), else by the rules when they're sure, the household's own product names counting as known things. A line whose
 * note holds a joining word is read again with its note as the rest of a comma list (`commaList`), which the parser
 * cut at its first comma, and split that way when the rules are sure of it. A name the rules only propose stays one
 * product for now, for the checks to look at (#1147).
 *
 * @param tx - The transaction.
 * @param texts - The names as written.
 * @returns Each splitting name's parts and joiner, by its text.
 */
async function splitsFor(tx: Tx, texts: readonly string[]): Promise<Map<string, SavedSplit>> {
  const lines = texts.flatMap((text) => {
    const read = parseIngredientLine(text);
    const joined = JOINING.test(read.name);
    const list = commaList(read.name, read.note);
    return joined || list !== null ? [{ text, name: read.name, joined, list }] : [];
  });
  const splits = new Map<string, SavedSplit>();
  if (lines.length === 0) return splits;
  const keys = lines.filter((line) => line.joined).map((line) => productKey(line.name));
  const judged =
    keys.length === 0
      ? []
      : await tx.productSplit.findMany({
          where: { key: { in: keys }, status: { in: ["split", "kept"] } },
        });
  const verdicts = new Map(judged.map((row) => [row.key, row]));
  let known: Set<string> | null = null;
  for (const line of lines) {
    const verdict = line.joined ? verdicts.get(productKey(line.name)) : undefined;
    if (verdict !== undefined) {
      if (verdict.status === "split") {
        splits.set(line.text, { parts: verdict.parts, joiner: verdict.joiner, listed: null });
      }
      continue;
    }
    // Read once, and only when a name has no verdict: a household has a few hundred names.
    known ??= new Set(
      (
        await tx.$queryRaw<{ key: string }[]>`
          SELECT k."key" FROM "product_key" k JOIN "product" p ON p."id" = k."product_id"
          WHERE p."deleted_at" IS NULL`
      ).map((row) => row.key),
    );
    const household = known;
    const isKnown = (candidate: string) => household.has(candidate);
    // The whole list first: when the rules are sure of it, it names more of the line than the name alone does.
    const listed = line.list === null ? null : splitName(line.list, isKnown);
    if (listed?.sure === true) {
      splits.set(line.text, { parts: listed.parts, joiner: listed.joiner, listed: line.list });
      continue;
    }
    const split = line.joined ? splitName(line.name, isKnown) : null;
    if (split?.sure === true) {
      splits.set(line.text, { parts: split.parts, joiner: split.joiner, listed: null });
    }
  }
  return splits;
}

/**
 * The products many names link (LST-10, LST-12), found or made as `findOrCreateProducts` does: a name that is several
 * things links one product per part, each part found by its own name or made in the starter map's category.
 *
 * @param tx - The transaction, at read committed.
 * @param names - The names as written (amounts and notes are set aside), each with the category a new product
 *   starts with.
 * @returns Each name's products by its text as given, since names keyed alike can split differently ("salt" and
 *   "salt, pepper, and paprika"); a name with nothing to key on has none.
 *
 * Side effects: may write `product` and `product_key`.
 */
export async function findOrCreateNamed(
  tx: Tx,
  names: readonly { readonly text: string; readonly category: Aisle | null }[],
): Promise<Map<string, NamedProducts>> {
  const splits = await splitsFor(
    tx,
    names.map((name) => name.text),
  );
  const wanted = names.flatMap((name) => {
    const split = splits.get(name.text);
    return split === undefined
      ? [name]
      : split.parts.map((part) => ({ text: part, category: categorize(part) }));
  });
  const found = await findOrCreateProducts(tx, wanted);
  const named = new Map<string, NamedProducts>();
  for (const name of names) {
    const split = splits.get(name.text);
    const parts: NamedPart[] = [];
    for (const text of split?.parts ?? [name.text]) {
      const id = found.get(productKey(text));
      if (id !== undefined && !parts.some((part) => part.id === id)) parts.push({ text, id });
    }
    if (parts.length > 0) {
      const several = parts.length > 1;
      named.set(name.text, {
        parts,
        joiner: several ? (split?.joiner ?? null) : null,
        listed: several ? (split?.listed ?? null) : null,
      });
    }
  }
  return named;
}

/**
 * The id of an item added for a later part of a split name: the same for the same item and part, so a replayed add
 * finds what it made. A UUID of version 8 (RFC 9562, custom), from SHA-256, as AI imports derive theirs.
 *
 * @param itemId - The item the name was added as, which the first part keeps.
 * @param index - The part's place, from 1.
 * @returns The id.
 */
export function partItemId(itemId: string, index: number): string {
  const hex = createHash("sha256")
    .update(`${itemId}/part/${String(index)}`)
    .digest("hex")
    .slice(0, 32);
  // The variant's two high bits are 10 (RFC 9562, 4.1), so the 17th digit is one of 8, 9, a, or b.
  const variant = "89ab".charAt(Number.parseInt(hex.charAt(16), 16) % 4);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
