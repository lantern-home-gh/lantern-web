// merge-suggestion.tsx: one suggested merge on the Merchants page: two merchants whose names look the same, with Merge
// and Not the same.
"use client";

import { Button } from "@/components/ui/button";

/**
 * A suggested merge (BUD-9, #1830): the merchant merged away and the one kept, from their names alone.
 *
 * @param props - The pair and what its buttons do.
 * @param props.keep - The merchant kept's name.
 * @param props.merge - The merchant merged into it's name.
 * @param props.words - The row's words.
 * @param props.words.looksLike - "Costco Wholesale looks like Costco".
 * @param props.words.merge - "Merge into Costco".
 * @param props.words.notSame - "Not the same".
 * @param props.words.notSameLabel - The Not the same button's name, naming both.
 * @param props.pending - Not the same is on its way.
 * @param props.onMerge - Opens the merge's confirmation.
 * @param props.onNotSame - Marks them not the same.
 */
export function MergeSuggestion({
  keep,
  merge,
  words,
  pending = false,
  onMerge,
  onNotSame,
}: {
  readonly keep: string;
  readonly merge: string;
  readonly words: {
    readonly looksLike: string;
    readonly merge: string;
    readonly notSame: string;
    readonly notSameLabel: string;
  };
  readonly pending?: boolean;
  readonly onMerge: () => void;
  readonly onNotSame: () => void;
}) {
  return (
    <li
      className="flex flex-wrap items-center gap-2 py-2 text-body"
      data-keep={keep}
      data-merge={merge}
    >
      <span className="min-w-0 flex-1">{words.looksLike}</span>
      <Button variant="outline" size="sm" onClick={onMerge}>
        {words.merge}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label={words.notSameLabel}
        pending={pending}
        onClick={onNotSame}
      >
        {words.notSame}
      </Button>
    </li>
  );
}
