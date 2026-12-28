// merge-suggestions.ts: the merchants that look the same, from their names alone, pure: offered as merges on the
// Merchants page until merged or marked not the same.

// BUD-9 (#1830, docs/decisions/1826-merchants.md, "Screens"): by #1829's rule, one normalized name a whole-word start
// of the other, or the same first word of four letters or more. Names alone, never whose transactions name them.

import { normalizePayee } from "@app/shared";

/** A merge offered: the merchant to keep, and the one merged into it. */
export interface MergeSuggestion {
  readonly keep: { readonly id: string; readonly name: string };
  readonly merge: { readonly id: string; readonly name: string };
}

/** A first word shorter than this is too common to say two merchants are the same. */
const FIRST_WORD_LETTERS = 4;

/**
 * Whether two normalized names look like one merchant.
 *
 * @param a - One name, normalized.
 * @param b - The other, normalized.
 * @returns True when one is a whole-word start of the other, or they share a first word of four letters or more.
 */
function looksSame(a: string, b: string): boolean {
  if (a === "" || b === "") return false;
  if (a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `)) return true;
  const first = a.split(" ")[0] ?? "";
  return first.length >= FIRST_WORD_LETTERS && first === b.split(" ")[0];
}

/**
 * The merges to offer: each pair of live merchants whose names look the same and that nobody marked not the same, the
 * shorter name kept (the more general one, "Costco" over "Costco Wholesale"), the first by name for equals.
 *
 * @param merchants - The household's merchants.
 * @param notSame - The pairs marked not the same.
 * @returns The suggestions, by the kept merchant's name.
 */
export function suggestedMerges(
  merchants: readonly { readonly id: string; readonly name: string; readonly archived: boolean }[],
  notSame: readonly { readonly merchantAId: string; readonly merchantBId: string }[],
): MergeSuggestion[] {
  const marked = new Set(notSame.map((pair) => `${pair.merchantAId}/${pair.merchantBId}`));
  const live = merchants
    .filter((merchant) => !merchant.archived)
    .map((merchant) => ({ ...merchant, key: normalizePayee(merchant.name) }))
    .sort((a, b) => a.key.length - b.key.length || a.name.localeCompare(b.name));
  const found: MergeSuggestion[] = [];
  for (const [index, keep] of live.entries()) {
    for (const merge of live.slice(index + 1)) {
      const [lower, higher] = [keep.id, merge.id].sort();
      if (marked.has(`${lower ?? ""}/${higher ?? ""}`) || !looksSame(keep.key, merge.key)) continue;
      found.push({
        keep: { id: keep.id, name: keep.name },
        merge: { id: merge.id, name: merge.name },
      });
    }
  }
  return found.sort((a, b) => a.keep.name.localeCompare(b.keep.name));
}
