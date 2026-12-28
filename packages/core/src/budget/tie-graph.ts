// tie-graph.ts: the ties around some transactions: the ties themselves, what each side brings, and each tie's amount
// worked out, for the listings, the month and year reads, the candidates, and the tie writes' shape check.

// BUD-10 (#1991; docs/decisions/1990-paid-back-several.md). Ties are many to many, but every tie keeps an end with no
// other tie, so a tie's amount depends only on the ties at the transaction with several. Reading two ties out from the
// transactions asked about is therefore enough: their own ties, then every tie of the transactions those reach.

import { allocateTies, type TieLink } from "@app/shared";
import type { Db, Tx } from "../db";
import { toPlainDate } from "../db/dates";

/** One tie as a transaction sees it: the other side, the tied amount, and how many other ties the other side has. */
export interface EntryTie {
  /** `paysBack` when the transaction is the income, `paidBackBy` when it's the expense. */
  readonly side: "paysBack" | "paidBackBy";
  readonly entryId: string;
  readonly payee: string | null;
  readonly date: ReturnType<typeof toPlainDate>;
  readonly amount: bigint;
  readonly otherTies: number;
}

/** The ties near some transactions, with what each side brings and each tie's amount. */
export interface TieGraph {
  /** The ties, in the order they were made. */
  readonly links: readonly TieLink[];
  /** What each side brings, by transaction: an income's total, or the payer's own share of an expense. */
  readonly brings: ReadonlyMap<string, bigint>;
  /** Each tie's amount, by tie. */
  readonly amounts: ReadonlyMap<string, bigint>;
  /** Each side's payee and day, by transaction. */
  readonly sides: ReadonlyMap<string, { readonly payee: string | null; readonly date: Date }>;
}

/** The ties as the reads select them. */
const TIE_SELECT = { id: true, incomeId: true, expenseId: true, createdAt: true } as const;

/** A tie as the reads select it. */
interface TieRow {
  readonly id: string;
  readonly incomeId: string;
  readonly expenseId: string;
  readonly createdAt: Date;
}

/**
 * The ties two out from some transactions, with what each side brings and each tie's amount.
 *
 * @param db - The database, or the transaction a write holds.
 * @param ids - The transactions asked about.
 * @returns The graph; the ties touching a deleted transaction are left out, though deleting one removes its ties.
 */
export async function tieGraph(db: Db | Tx, ids: readonly string[]): Promise<TieGraph> {
  if (ids.length === 0) return graphOf(db, []);
  const near = await db.budgetTie.findMany({
    where: { OR: [{ incomeId: { in: [...ids] } }, { expenseId: { in: [...ids] } }] },
    select: TIE_SELECT,
  });
  const asked = new Set(ids);
  const reached = [
    ...new Set(near.flatMap((tie) => [tie.incomeId, tie.expenseId]).filter((id) => !asked.has(id))),
  ];
  const far =
    reached.length === 0
      ? []
      : await db.budgetTie.findMany({
          where: { OR: [{ incomeId: { in: reached } }, { expenseId: { in: reached } }] },
          select: TIE_SELECT,
        });
  return graphOf(db, [...new Map([...near, ...far].map((tie) => [tie.id, tie])).values()]);
}

/**
 * Every tie of one adult's, with what each side brings and each tie's amount, for the candidates, which must know
 * which of the adult's transactions can still take a tie.
 *
 * @param db - The database.
 * @param memberId - The adult; both sides of a tie are theirs.
 * @returns The graph.
 */
export async function memberTieGraph(db: Db | Tx, memberId: string): Promise<TieGraph> {
  const rows = await db.budgetTie.findMany({
    where: { income: { paidByMemberId: memberId } },
    select: TIE_SELECT,
  });
  return graphOf(db, rows);
}

/**
 * A graph from its ties: their sides read, what each brings, and each tie's amount in the order made.
 *
 * @param db - The database.
 * @param rows - The ties, any order.
 * @returns The graph.
 */
async function graphOf(db: Db | Tx, rows: readonly TieRow[]): Promise<TieGraph> {
  if (rows.length === 0) {
    return { links: [], brings: new Map(), amounts: new Map(), sides: new Map() };
  }
  const entries = await db.budgetEntry.findMany({
    where: {
      id: { in: [...new Set(rows.flatMap((tie) => [tie.incomeId, tie.expenseId]))] },
      deletedAt: null,
    },
    select: {
      id: true,
      payee: true,
      date: true,
      amount: true,
      paidByMemberId: true,
      shares: { select: { memberId: true, amount: true } },
    },
  });
  const live = new Map(entries.map((entry) => [entry.id, entry]));
  const links = rows
    .filter((tie) => live.has(tie.incomeId) && live.has(tie.expenseId))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((tie) => ({ id: tie.id, incomeId: tie.incomeId, expenseId: tie.expenseId }));
  const brings = new Map<string, bigint>();
  for (const link of links) {
    brings.set(link.incomeId, live.get(link.incomeId)?.amount ?? 0n);
    const expense = live.get(link.expenseId);
    brings.set(
      link.expenseId,
      (expense?.shares ?? [])
        .filter((share) => share.memberId === expense?.paidByMemberId)
        .reduce((sum, share) => sum + share.amount, 0n),
    );
  }
  return { links, brings, amounts: allocateTies(links, brings), sides: live };
}

/**
 * How many ties each transaction in a graph has.
 *
 * @param links - The ties.
 * @returns The count, by transaction.
 */
export function tieCounts(links: readonly TieLink[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const link of links) {
    counts.set(link.incomeId, (counts.get(link.incomeId) ?? 0) + 1);
    counts.set(link.expenseId, (counts.get(link.expenseId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Each transaction's ties as it sees them, in the order they were made.
 *
 * @param db - The database, or the transaction a write holds.
 * @param ids - The transactions.
 * @returns Their ties, by transaction; one without ties has none in the map.
 */
export async function tiesAround(
  db: Db | Tx,
  ids: readonly string[],
): Promise<Map<string, EntryTie[]>> {
  const graph = await tieGraph(db, ids);
  const asked = new Set(ids);
  const counts = tieCounts(graph.links);
  const ties = new Map<string, EntryTie[]>();
  const add = (id: string, side: EntryTie["side"], otherId: string, tieId: string) => {
    const row = graph.sides.get(otherId);
    if (!asked.has(id) || row === undefined) return;
    ties.set(id, [
      ...(ties.get(id) ?? []),
      {
        side,
        entryId: otherId,
        payee: row.payee,
        date: toPlainDate(row.date),
        amount: graph.amounts.get(tieId) ?? 0n,
        otherTies: (counts.get(otherId) ?? 1) - 1,
      },
    ]);
  };
  for (const link of graph.links) {
    add(link.incomeId, "paysBack", link.expenseId, link.id);
    add(link.expenseId, "paidBackBy", link.incomeId, link.id);
  }
  return ties;
}

/**
 * The total each transaction's ties take out of the totals.
 *
 * @param db - The database.
 * @param ids - The transactions.
 * @returns The tied total, by transaction; one without ties is left out.
 */
export async function tiedTotals(
  db: Db | Tx,
  ids: readonly string[],
): Promise<Map<string, bigint>> {
  const graph = await tieGraph(db, ids);
  const asked = new Set(ids);
  const totals = new Map<string, bigint>();
  for (const link of graph.links) {
    const amount = graph.amounts.get(link.id) ?? 0n;
    for (const id of [link.incomeId, link.expenseId]) {
      if (asked.has(id)) totals.set(id, (totals.get(id) ?? 0n) + amount);
    }
  }
  return totals;
}
