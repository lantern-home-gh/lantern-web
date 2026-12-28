// tie-candidates.ts: the transactions a tie's other side can be chosen from: the adult's own of the other kind that
// the tie's shape allows and that have something left, from any month, nearest in date first, narrowed by payee.

// BUD-10 (#1900, #1991; docs/decisions/1890-paid-back.md and
// 1990-paid-back-several.md). A budget can hold years of transactions, so this reads a page and no more: up to `limit`
// on or before the day and up to `limit` after it, each through the date index in its direction, then merges them by
// distance and keeps `limit`. That's the nearest `limit` overall, since the nearest N can't include more than N from
// either side. Which can't be chosen comes from the adult's ties, far fewer than their transactions, read whole.

import type { BudgetTieCandidate, BudgetTieCandidatesQuery } from "@app/shared";
import type { Db } from "../db";
import { toPlainDate } from "../db/dates";
import { NotFoundError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { entryKind } from "./entries";
import { memberTieGraph, tieCounts } from "./tie-graph";

/** How many candidates a read gives when it isn't told. */
export const TIE_CANDIDATES_LIMIT = 10;

/**
 * The candidates for the other side of a transaction's tie.
 *
 * @param db - The database.
 * @param principal - The adult who paid the transaction.
 * @param query - The transaction, words to find in the payee (case ignored), and how many to give.
 * @returns The candidates, nearest in date first and then the later, each with what it has left to bring to a tie (an
 *   income's total, or the adult's own share of an expense, less what its ties take) and how many ties it has. None
 *   when the transaction is one of several another has, or has nothing left itself.
 * @throws As budgetMember: ForbiddenError (a child, the contributor, a display) and ConflictError `budget_off`;
 *   NotFoundError for a transaction that isn't the adult's own, or is deleted.
 */
export async function listTieCandidates(
  db: Db,
  principal: Principal,
  query: BudgetTieCandidatesQuery,
): Promise<BudgetTieCandidate[]> {
  const memberId = await budgetMember(db, principal);
  const subject = await db.budgetEntry.findFirst({
    where: { id: query.entry, paidByMemberId: memberId, deletedAt: null },
    select: { id: true, date: true },
  });
  if (subject === null) throw new NotFoundError("No such transaction.");
  const kind = await entryKind(db, subject.id);
  if (kind === null) return [];
  const other = kind === "income" ? "expense" : "income";
  const limit = query.limit ?? TIE_CANDIDATES_LIMIT;
  // The shape (docs/decisions/1990-paid-back-several.md): every tie keeps an end with no other tie.
  const graph = await memberTieGraph(db, memberId);
  const counts = tieCounts(graph.links);
  const partners = new Map<string, string[]>();
  const used = new Map<string, bigint>();
  for (const link of graph.links) {
    partners.set(link.incomeId, [...(partners.get(link.incomeId) ?? []), link.expenseId]);
    partners.set(link.expenseId, [...(partners.get(link.expenseId) ?? []), link.incomeId]);
    const amount = graph.amounts.get(link.id) ?? 0n;
    used.set(link.incomeId, (used.get(link.incomeId) ?? 0n) + amount);
    used.set(link.expenseId, (used.get(link.expenseId) ?? 0n) + amount);
  }
  const leftOf = (id: string) => (graph.brings.get(id) ?? 0n) - (used.get(id) ?? 0n);
  // One of several another has: a partner with other ties.
  const oneOfSeveral = (id: string) =>
    (partners.get(id) ?? []).some((partner) => (counts.get(partner) ?? 0) > 1);
  const subjectTied = (counts.get(subject.id) ?? 0) > 0;
  if (oneOfSeveral(subject.id) || (subjectTied && leftOf(subject.id) <= 0n)) return [];
  // A tied subject takes only untied ones; an untied one also takes those with several, or with one, that have
  // something left. Already tied to the subject is left out with the rest of the tied.
  const excluded = [...counts.keys()].filter(
    (id) => subjectTied || oneOfSeveral(id) || leftOf(id) <= 0n,
  );
  const where: Prisma.BudgetEntryWhereInput = {
    id: { notIn: [subject.id, ...excluded] },
    paidByMemberId: memberId,
    deletedAt: null,
    amount: { gt: 0n },
    parts: { some: { category: { kind: other } } },
    ...(query.q === undefined
      ? {}
      : { payee: { contains: query.q, mode: "insensitive" as const } }),
  };
  const select = {
    id: true,
    payee: true,
    date: true,
    amount: true,
    shares: { where: { memberId }, select: { amount: true } },
  } satisfies Prisma.BudgetEntrySelect;
  const [before, after] = await Promise.all([
    db.budgetEntry.findMany({
      where: { ...where, date: { lte: subject.date } },
      select,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: limit,
    }),
    db.budgetEntry.findMany({
      where: { ...where, date: { gt: subject.date } },
      select,
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      take: limit,
    }),
  ]);
  const day = toPlainDate(subject.date);
  const distance = (date: Date) =>
    Math.abs(toPlainDate(date).since(day, { largestUnit: "days" }).days);
  return (
    [...before, ...after]
      .sort((a, b) => distance(a.date) - distance(b.date) || b.date.getTime() - a.date.getTime())
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        payee: row.payee,
        date: toPlainDate(row.date),
        amount: Number(row.amount),
        tieAmount: graph.brings.has(row.id)
          ? Number(leftOf(row.id))
          : other === "income"
            ? Number(row.amount)
            : row.shares.reduce((sum, share) => sum + Number(share.amount), 0),
        ties: counts.get(row.id) ?? 0,
      }))
      // An untied expense whose own share is nothing (all of it split to others) has nothing to give.
      .filter((candidate) => candidate.tieAmount > 0)
  );
}
