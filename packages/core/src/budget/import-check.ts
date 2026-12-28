// import-check.ts: a statement's lines checked before importing: those imported into the account before, and those
// that may be a transaction already entered another way, for the import's preview to mark. It writes nothing.

// "Another way" is typed, a repeat's monthly copy, or a receipt: anything but a statement, whose lines the duplicate key
// already finds. A transaction looks the same as a line with the same amount, its sign aside, within SIMILAR_DAYS of
// its day, since a card payment typed on the day reaches the bank a day or two later. NOTE: the sign is set aside
// because a statement signs money by whether it left the account and a transaction by its category's direction
// (spending positive, #1601), and a line's category isn't chosen yet when the preview asks. Each transaction answers
// for one line at most, the closest in days, earlier lines first, so two coffees the same day and one typed aren't
// both taken for it (BUD-7).

import {
  Temporal,
  type BudgetImportCheck,
  type BudgetImportCheckResponse,
  type BudgetSimilarEntry,
} from "@app/shared";
import type { Db } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { NotFoundError } from "../errors";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { duplicateKey } from "./imports";
import { merchantMatcher } from "./merchants";

/** How many days from a line's day a transaction entered another way may be and still look like it. */
export const SIMILAR_DAYS = 3;

type CheckLine = BudgetImportCheck["lines"][number];

/** A transaction a line may be, as read for the check. */
interface Candidate {
  readonly id: string;
  readonly date: Temporal.PlainDate;
  readonly amount: bigint;
  readonly payee: string | null;
}

/**
 * Checks a statement's lines before importing them.
 *
 * @param db - The database.
 * @param principal - An adult or admin, who is importing.
 * @param input - The account (null for a new one) and the lines, each with its place among identical lines.
 * @returns For each line in order, whether it was imported into the account before, and for a line not imported
 *   before, the caller's transaction entered another way it may be and the merchant it names (BUD-9), which the
 *   answer gives as a payee rule too for the bundles from before merchants.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`; NotFoundError for an account not the caller's.
 */
export async function checkImport(
  db: Db,
  principal: Principal,
  input: BudgetImportCheck,
): Promise<BudgetImportCheckResponse> {
  const memberId = await budgetMember(db, principal);
  const imported = await importedLines(db, memberId, input);
  const similar = await similarEntries(db, memberId, input.lines, imported);
  const match = await merchantMatcher(db, memberId);
  return {
    lines: input.lines.map((line, index) => {
      const found =
        imported[index] === true ? { filing: null, newName: null } : match(line.payee, line.note);
      const merchant = found.filing;
      return {
        imported: imported[index] === true,
        similar: similar[index] ?? null,
        merchant,
        newName: found.newName,
        // Only what an alias files: a suggestion waits to be confirmed, which the older bundles can't do.
        rule:
          merchant?.how !== "alias" || merchant.categoryId === null
            ? null
            : { id: merchant.id, categoryId: merchant.categoryId, split: merchant.split },
      };
    }),
  };
}

/**
 * Which lines were imported into the account before: their duplicate keys are taken, by a transaction deleted since
 * too, which importing again wouldn't bring back.
 *
 * @param db - The database.
 * @param memberId - The importer.
 * @param input - The check.
 * @returns A flag per line; all false for a new account.
 * @throws NotFoundError for an account not the importer's.
 */
async function importedLines(
  db: Db,
  memberId: string,
  input: BudgetImportCheck,
): Promise<boolean[]> {
  if (input.accountId === null) return input.lines.map(() => false);
  const account = await db.budgetAccount.findFirst({
    where: { id: input.accountId, memberId },
    select: { id: true },
  });
  if (account === null) throw new NotFoundError("There is no such account.");
  const keys = input.lines.map((line) => duplicateKey(account.id, line));
  const rows = await db.budgetEntry.findMany({
    where: { duplicateKey: { in: keys } },
    select: { duplicateKey: true },
  });
  const taken = new Set(rows.map((row) => row.duplicateKey));
  return keys.map((key) => taken.has(key));
}

/**
 * The importer's transactions entered another way that the lines not imported before may be.
 *
 * @param db - The database.
 * @param memberId - The importer, whose transactions as payer are searched.
 * @param lines - The lines.
 * @param imported - Which were imported before, which are left alone.
 * @returns The transaction each line may be, or null, in order.
 */
async function similarEntries(
  db: Db,
  memberId: string,
  lines: readonly CheckLine[],
  imported: readonly boolean[],
): Promise<(BudgetSimilarEntry | null)[]> {
  const open = lines.filter((_, index) => imported[index] !== true);
  const [earliest, ...rest] = open.map((line) => line.date);
  if (earliest === undefined) return lines.map(() => null);
  const span = rest.reduce(
    (range, date) => ({
      first: Temporal.PlainDate.compare(date, range.first) < 0 ? date : range.first,
      last: Temporal.PlainDate.compare(date, range.last) > 0 ? date : range.last,
    }),
    { first: earliest, last: earliest },
  );
  const rows = await db.budgetEntry.findMany({
    where: {
      paidByMemberId: memberId,
      deletedAt: null,
      source: { not: "csv" },
      amount: {
        in: [...new Set(open.flatMap((line) => [BigInt(line.amount), -BigInt(line.amount)]))],
      },
      date: {
        gte: fromPlainDate(span.first.subtract({ days: SIMILAR_DAYS })),
        lte: fromPlainDate(span.last.add({ days: SIMILAR_DAYS })),
      },
    },
    select: { id: true, date: true, amount: true, payee: true },
    orderBy: { date: "asc" },
  });
  const candidates: Candidate[] = rows.map((row) => ({ ...row, date: toPlainDate(row.date) }));
  const claimed = new Set<string>();
  return lines.map((line, index) => {
    if (imported[index] === true) return null;
    const match = closest(candidates, claimed, line);
    if (match === null) return null;
    claimed.add(match.id);
    return { id: match.id, date: match.date, amount: Number(match.amount), payee: match.payee };
  });
}

/**
 * The unclaimed transaction with the line's amount, its sign aside, closest to its day, within {@link SIMILAR_DAYS}.
 *
 * @param candidates - The transactions searched.
 * @param claimed - Those already taken by earlier lines.
 * @param line - The line.
 * @returns The transaction, or null.
 */
function closest(
  candidates: readonly Candidate[],
  claimed: ReadonlySet<string>,
  line: CheckLine,
): Candidate | null {
  const amount = magnitude(BigInt(line.amount));
  let best: { candidate: Candidate; days: number } | null = null;
  for (const candidate of candidates) {
    const days = Math.abs(candidate.date.until(line.date, { largestUnit: "day" }).days);
    const fits =
      !claimed.has(candidate.id) && magnitude(candidate.amount) === amount && days <= SIMILAR_DAYS;
    if (fits && (best === null || days < best.days)) best = { candidate, days };
  }
  return best?.candidate ?? null;
}

/**
 * An amount without its sign.
 *
 * @param amount - Minor units.
 * @returns Its size.
 */
function magnitude(amount: bigint): bigint {
  return amount < 0n ? -amount : amount;
}
