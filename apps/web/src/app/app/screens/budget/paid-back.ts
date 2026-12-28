// paid-back.ts: what ties between incomes and the expenses they pay back look like on screen: which transactions can
// be chosen for another tie, what's left to tie, and what each tie's line says.

// BUD-10 (#1893, #1900, #1992; docs/decisions/1890-paid-back.md, 1990-paid-back-several.md). The server reads the
// candidates from any month; this is the same rule over what the device has cached, for offline. The candidates are
// the adult's own transactions of the other kind with totals above zero that the shape allows (a tied transaction
// takes only untied ones; an untied one also takes one that has ties, unless it's one of several another has) and that
// have something left to give, nearest in date first and then the later, matched by payee ignoring accents and case.
import {
  budgetShares,
  entryParts,
  entryTies,
  paidBackByTies,
  paysBackTies,
  type BudgetEntry,
  type BudgetTie,
} from "@app/shared";

/** A category's kind, by id. */
type KindOf = (categoryId: string) => "income" | "expense" | undefined;

/**
 * A transaction's kind, from its parts' categories, which are all of one kind.
 *
 * @param entry - The transaction.
 * @param kindOf - A category's kind.
 * @returns Its kind, or undefined while its categories aren't known.
 */
export function kindOfEntry(entry: BudgetEntry, kindOf: KindOf): "income" | "expense" | undefined {
  const [first] = entryParts(entry);
  return first === undefined ? undefined : kindOf(first.categoryId);
}

/**
 * Text folded for matching: accents and case set aside.
 *
 * @param text - The text.
 * @returns It folded.
 */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}

/**
 * The transactions the other side of a tie can be chosen from.
 *
 * @param subject - The transaction being tied.
 * @param entries - The adult's own transactions around its day, as their budget reads them.
 * @param meId - The adult.
 * @param kindOf - A category's kind.
 * @param query - Words to find in the payee; empty for all.
 * @returns The candidates, nearest in date first, then the later.
 */
export function tieCandidates(
  subject: BudgetEntry,
  entries: readonly BudgetEntry[],
  meId: string,
  kindOf: KindOf,
  query: string,
): BudgetEntry[] {
  const own = kindOfEntry(subject, kindOf);
  const other = own === "income" ? "expense" : own === "expense" ? "income" : undefined;
  const words = fold(query.trim());
  const seen = new Set<string>();
  const subjectTied = entryTies(subject).length > 0;
  const distance = (entry: BudgetEntry) =>
    Math.abs(entry.date.since(subject.date, { largestUnit: "days" }).days);
  return entries
    .filter((entry) => {
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return (
        entry.id !== subject.id &&
        entry.paidByMemberId === meId &&
        entry.amount > 0 &&
        other !== undefined &&
        kindOfEntry(entry, kindOf) === other &&
        mayTake(entry, subjectTied) &&
        tieLeftOf(entry, other) > 0 &&
        (words === "" || fold(entry.payee ?? "").includes(words))
      );
    })
    .sort(
      (a, b) => distance(a) - distance(b) || b.date.toString().localeCompare(a.date.toString()),
    );
}

/**
 * Whether a transaction may be the other side of a new tie, by the shape: untied, or, when the transaction being tied
 * is untied itself, tied without being one of several another has.
 *
 * @param entry - The candidate.
 * @param subjectTied - Whether the transaction being tied already has ties.
 * @returns True when the tie would keep the shape.
 */
function mayTake(entry: BudgetEntry, subjectTied: boolean): boolean {
  const ties = entryTies(entry);
  if (ties.length === 0) return true;
  return !subjectTied && !oneOfSeveral(entry);
}

/**
 * Whether a transaction is one of several another has: its one tie is to a transaction with other ties, so it can take
 * no more (docs/decisions/1990-paid-back-several.md).
 *
 * @param entry - The transaction.
 * @returns True when it can take no more ties.
 */
export function oneOfSeveral(entry: BudgetEntry): boolean {
  return entryTies(entry).some((tie) => (tie.otherTies ?? 0) > 0);
}

/**
 * What a side brings to a tie, for the overlay: an income's total, or the adult's own share of an expense.
 *
 * @param entry - The transaction, as its payer's budget reads it.
 * @param kind - Its kind.
 * @returns The amount, in minor units.
 */
export function tieAmountOf(entry: BudgetEntry, kind: "income" | "expense"): number {
  return kind === "income"
    ? entry.amount
    : budgetShares(entry).reduce((sum, share) => sum + share.amount, 0);
}

/**
 * What a side has left to bring to another tie: what it brings less what its ties already take.
 *
 * @param entry - The transaction, as its payer's budget reads it.
 * @param kind - Its kind.
 * @returns The amount, in minor units; zero or less when its ties take it all.
 */
export function tieLeftOf(entry: BudgetEntry, kind: "income" | "expense"): number {
  return tieAmountOf(entry, kind) - entryTies(entry).reduce((sum, tie) => sum + tie.amount, 0);
}

/** What one tie's line says, with the tie it's about. */
export interface TieWords {
  readonly key: "paidBackBy" | "paysBack" | "paysBackAmount";
  readonly tie: BudgetTie;
  readonly payee: string | null;
  readonly amount: number;
}

/**
 * What a tied row says, a line per tie in the order tied: "Paid back £217.00 by Kelly Parker" on the expense, and
 * "Pays back Tres Amigos" on the income, or "Pays back £40.00 of Cinema" once it pays back several, since the amounts
 * then differ from the expenses'.
 *
 * @param entry - The transaction.
 * @returns The lines' keys and values; none for an untied one.
 */
export function tieWords(entry: BudgetEntry): TieWords[] {
  const paidBy = paidBackByTies(entry).map((tie) => ({
    key: "paidBackBy" as const,
    tie,
    payee: tie.payee,
    amount: tie.amount,
  }));
  const pays = paysBackTies(entry);
  return [
    ...paidBy,
    ...pays.map((tie) => ({
      key: pays.length > 1 ? ("paysBackAmount" as const) : ("paysBack" as const),
      tie,
      payee: tie.payee,
      amount: tie.amount,
    })),
  ];
}
