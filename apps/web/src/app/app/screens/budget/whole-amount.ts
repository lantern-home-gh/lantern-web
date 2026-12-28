// whole-amount.ts: a transaction's whole amount beside the part of it a row shows, a split's share or a bill's part
// filed in a category, shown smaller and muted, and left out when the row shows the whole.

// BUD-4's shares and BUD-9's parts (#1888). Every reader's transaction carries its total (`amount`), the payer's or
// not; only the split itself is the payer's alone, so showing the total tells nobody else's share.

/**
 * The whole amount to show beside a row's own, or none when the row shows it all.
 *
 * @param shown - The row's amount, in minor units: the budget's share, or the part filed in the category.
 * @param total - The transaction's whole amount, in minor units.
 * @returns The total, or null when it's the amount shown.
 */
export function wholeBeside(shown: bigint, total: bigint): bigint | null {
  return shown === total ? null : total;
}

/**
 * The row's amount as it's read out: the amount shown, and the whole where there's one.
 *
 * @param shown - The amount shown, formatted.
 * @param whole - The whole, formatted, or null.
 * @param of - Words for "of {total}".
 * @returns Such as "£50.00 of £100.00", or "£50.00".
 */
export function amountWords(
  shown: string,
  whole: string | null,
  of: (total: string) => string,
): string {
  return whole === null ? shown : `${shown} ${of(whole)}`;
}
