// tie-chooser.tsx: choosing the other side of a paid-back tie: a search by payee over the adult's own transactions of
// the other kind from any month, nearest in date first, each a button that ties it.

// BUD-10 (#1893). Keyboard first: the search, Tab, and Enter on a candidate.
"use client";

import { useId } from "react";
import { TextField } from "@/components/text-field";

/** A candidate as the chooser lists it. */
export interface TieChoice {
  readonly id: string;
  readonly payee: string;
  /** Its day, worded. */
  readonly when: string;
  /** Its amount, formatted. */
  readonly amount: string;
}

/** The most candidates listed at once; the search narrows the rest. */
const SHOWN = 10;

/** The chooser's words. */
export interface TieChooserWords {
  readonly title: string;
  readonly search: string;
  readonly none: string;
  /** A line above the choices, such as that they're only what's on this device. */
  readonly note?: string;
  /** The button's accessible name, from the candidate. */
  readonly choose: (choice: TieChoice) => string;
}

/**
 * The chooser.
 *
 * @param props - The chooser.
 * @param props.words - Its words.
 * @param props.query - The search as typed.
 * @param props.onQuery - Takes the search changed.
 * @param props.choices - The candidates, nearest first.
 * @param props.onChoose - Ties the one chosen.
 * @param props.searchRef - The search field, for moving the focus back to it.
 */
export function TieChooser({
  words,
  query,
  onQuery,
  choices,
  onChoose,
  searchRef,
}: {
  readonly words: TieChooserWords;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly choices: readonly TieChoice[];
  readonly onChoose: (id: string) => void;
  readonly searchRef?: React.Ref<HTMLInputElement>;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h3 id={titleId} className="text-body font-semibold">
        {words.title}
      </h3>
      <TextField
        ref={searchRef}
        label={words.search}
        value={query}
        autoComplete="off"
        onChange={(event) => {
          onQuery(event.target.value);
        }}
      />
      {words.note !== undefined && (
        <p className="text-caption text-text-muted" role="status">
          {words.note}
        </p>
      )}
      {choices.length === 0 ? (
        <p className="text-caption text-text-muted">{words.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
          {choices.slice(0, SHOWN).map((choice) => (
            <li key={choice.id}>
              <button
                type="button"
                aria-label={words.choose(choice)}
                className="flex w-full items-baseline gap-3 px-3 py-2 text-left text-body outline-none hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => {
                  onChoose(choice.id);
                }}
              >
                <span className="w-16 shrink-0 text-caption text-text-muted">{choice.when}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{choice.payee}</span>
                <span className="tabular-nums">{choice.amount}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
