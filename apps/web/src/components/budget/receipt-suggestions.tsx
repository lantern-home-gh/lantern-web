// receipt-suggestions.tsx: what a receipt says that a transaction's form doesn't, each value with Use, and Use all and
// Skip, in the transaction's editor.
"use client";

import { useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { focusRowProps, useFocusHandoff } from "@/lib/use-focus-handoff";

/** One value the receipt gives, in words. */
export interface ReceiptSuggestionRow {
  /** Steady while it's offered: what the value is for. */
  readonly key: string;
  /** What it is: "Amount", "Day". */
  readonly field: string;
  /** The receipt's value, worded. */
  readonly value: string;
  /** The form's value now, worded, or null for none. */
  readonly now: string | null;
  /** The Use button's name: "Use the receipt's amount". */
  readonly useLabel: string;
}

/**
 * A receipt's suggestions (BUD-8, #2040): each value it gives that the form doesn't, with Use, then Use all and Skip.
 * A used value leaves the list, the focus moving to the next one's Use, and once none is left the list says so. Nothing
 * is saved here: Use only changes the form.
 *
 * @param props - The suggestions and what their buttons do.
 * @param props.rows - The values still differing, in the form's order.
 * @param props.words - The panel's words.
 * @param props.words.title - "The receipt says".
 * @param props.words.now - "now $60.00", for the form's value.
 * @param props.words.use - "Use".
 * @param props.words.useAll - "Use all".
 * @param props.words.skip - "Skip".
 * @param props.words.done - What's said once every value is in the form.
 * @param props.onUse - Uses one value, by its key.
 * @param props.onUseAll - Uses every value left.
 * @param props.onSkip - Closes the panel, using none.
 */
export function ReceiptSuggestions({
  rows,
  words,
  onUse,
  onUseAll,
  onSkip,
}: {
  readonly rows: readonly ReceiptSuggestionRow[];
  readonly words: {
    readonly title: string;
    readonly now: (value: string) => string;
    readonly use: string;
    readonly useAll: string;
    readonly skip: string;
    readonly done: string;
  };
  readonly onUse: (key: string) => void;
  readonly onUseAll: () => void;
  readonly onSkip: () => void;
}) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The last value used takes the list with it, so the focus goes to the heading above what's said instead.
  const handoffRef = useFocusHandoff(() => headingRef.current);
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-card border border-border bg-surface p-3"
    >
      <h3
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="text-body font-semibold outline-none"
      >
        {words.title}
      </h3>
      {/* Kept mounted when empty, so the hand-off still sees the last row go and moves the focus to the heading. */}
      <ul
        ref={handoffRef}
        hidden={rows.length === 0}
        className="flex flex-col divide-y divide-border"
      >
        {rows.map((row) => (
          <li
            key={row.key}
            {...focusRowProps(row.key)}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-body"
          >
            <span className="w-24 shrink-0 text-caption font-semibold text-text-muted">
              {row.field}
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{row.value}</span>
              {row.now !== null && (
                <span className="text-caption text-text-muted"> · {words.now(row.now)}</span>
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={row.useLabel}
              onClick={() => {
                onUse(row.key);
              }}
            >
              {words.use}
            </Button>
          </li>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p role="status" className="text-caption text-text-muted">
          {words.done}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={onUseAll}>
            {words.useAll}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onSkip}>
            {words.skip}
          </Button>
        </div>
      )}
    </section>
  );
}
