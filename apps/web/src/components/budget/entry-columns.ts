// entry-columns.ts: the columns a category's transactions are laid out in on the Month page, shared by the table's
// header and its rows.

// BUD-6 (#1888). A size container: from 36rem of the panel's own width, five columns, Day, Merchant, Memo, Amount, and
// the row's control; narrower, a transaction folds into two lines (its day, merchant, amount, and control, then its
// memo), and the column headers are kept for screen readers alone.

/** A transaction's row: its cells on the columns, folded onto two lines when narrow. */
export const ENTRY_ROW =
  "grid grid-cols-[4.5rem_minmax(0,1fr)_auto_2.75rem] items-center gap-x-3 @xl:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_8rem_5.5rem]";

/**
 * The header row's group: read by screen readers only when narrow, where rows fold. On the group, not the padded row,
 * since Tailwind's not-sr-only also sets padding and margin to 0, which would wipe out the row's own (#1902).
 */
export const ENTRY_HEADER_GROUP = "sr-only @xl:not-sr-only";

/** Each column's place in a transaction's row, wide and narrow. */
export const ENTRY_CELL = {
  day: "col-start-1 row-start-1",
  merchant: "col-start-2 row-start-1 min-w-0",
  memo: "col-span-3 col-start-2 row-start-2 min-w-0 @xl:col-span-1 @xl:col-start-3 @xl:row-start-1",
  amount: "col-start-3 row-start-1 text-right @xl:col-start-4",
  control: "col-start-4 row-start-1 justify-self-end @xl:col-start-5",
} as const;
