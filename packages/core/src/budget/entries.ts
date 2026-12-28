// entries.ts: transactions: what an adult paid or received, added with an id their browser chose, changed and deleted
// by the payer, and read a month at a time through the shares that count in a budget.

// Every write replays safely, as the offline queue resends it (DSP-8): an add with the same id is the same transaction,
// a change sets values rather than adding to them, and deleting one already deleted changes nothing. Writes to one
// transaction run read committed under its row lock, so two devices' changes land one after the other (BUD-3).

// A split (BUD-4) is the shares a total divides into, one per adult, adding up to it; the browser works out equal and
// percentage splits, giving the payer the odd cent, and the server checks the sum. Each other adult's share is filed
// under their own category, starting as the payer's, and keeps the category they chose while their share survives a
// change to the split.

// A bill across categories (BUD-9, #1828) is one transaction with a part per category, adding up to its total; each
// part is split on its own, so a share is one adult's share of one part. Most transactions have one part, which the
// older body's `categoryId` and `split` still describe.

import type {
  BudgetEntriesQuery,
  BudgetEntry,
  BudgetEntryPatch,
  BudgetSplitPart,
  NewBudgetEntry,
} from "@app/shared";
import { nowInstant, tieShows, wholeShare } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate, toPlainDate } from "../db/dates";
import { ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import type { BudgetCategoryKind, Prisma } from "../generated/prisma/client";
import type { Principal } from "../principal";
import { uuidv7 } from "../ids";
import { budgetAccess, budgetMember, ensureOwnBudget } from "./access";
import { checkMerchant, learnAlias } from "./merchant-check";
import { tiesAround, type EntryTie } from "./tie-graph";

/** A transaction read with its shares, and its parts in the bill's order with theirs. */
const WITH_SHARES = {
  shares: true,
  parts: { orderBy: { position: "asc" }, include: { shares: true } },
} as const satisfies Prisma.BudgetEntryInclude;
type EntryRow = Prisma.BudgetEntryGetPayload<{ include: typeof WITH_SHARES }>;

/** One share a split plans: whose, how much, and the category it's filed under in their budget. */
export interface PlannedShare {
  readonly memberId: string;
  readonly amount: bigint;
  readonly categoryId: string;
}

/** One part a write plans: the payer's category, its amount, and its shares, the payer's first. */
export interface PlannedPart {
  readonly categoryId: string;
  readonly amount: bigint;
  readonly shares: readonly PlannedShare[];
}

/** What a write gives for a bill's categories: its parts, or the one-part shorthand of a category and a split. */
export interface PartsInput {
  readonly parts?: readonly {
    readonly categoryId: string;
    readonly amount: number;
    readonly split?: readonly BudgetSplitPart[];
  }[];
  readonly categoryId?: string;
  readonly split?: readonly BudgetSplitPart[];
}

/**
 * Adds a transaction the caller paid or received, whole in their own budget or split with other adults (BUD-4).
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param input - The transaction, and optionally its id, minted in the browser.
 * @param options - Where it came from, for one an AI import read (BUD-8).
 * @param options.source - `receipt` for a receipt's spending; `typed` by default.
 * @param options.receiptFile - The receipt's stored file under `receipts/`, or null for none.
 * @returns It as the caller's budget sees it, and whether this call made it: the same id answers with the transaction
 *   as it is, so a replay never adds it twice.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`; ConflictError `exists` for an id used by someone
 *   else's or a deleted transaction; NotFoundError for an unknown category; ValidationFailedError `archived_category`,
 *   `unknown_merchant` for a merchant that doesn't exist or is archived, or as {@link planParts} for the parts.
 * Side effects: writes `budget_entry`, its `budget_entry_part`s, and their `budget_share`s (and the caller's `budget`
 *   on first use); publishes a `budget_entry` notice.
 */
export async function createBudgetEntry(
  db: Db,
  principal: Principal,
  input: NewBudgetEntry,
  options: { readonly source?: "typed" | "receipt"; readonly receiptFile?: string | null } = {},
): Promise<{ readonly entry: BudgetEntry; readonly created: boolean }> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    if (input.id !== undefined) {
      const existing = await tx.budgetEntry.findUnique({
        where: { id: input.id },
        include: WITH_SHARES,
      });
      if (existing !== null) {
        if (existing.paidByMemberId !== memberId || existing.deletedAt !== null) {
          throw new ConflictError("A transaction with this id is somewhere else.", "exists");
        }
        return { entry: await withTies(tx, existing, memberId, memberId), created: false };
      }
    }
    const total = BigInt(input.amount);
    const parts = await planParts(tx, memberId, total, input, []);
    if (input.merchantId !== null) await checkMerchant(tx, input.merchantId);
    await ensureOwnBudget(tx, memberId);
    const created = await tx.budgetEntry.create({
      data: {
        id: input.id ?? uuidv7(),
        date: fromPlainDate(input.date),
        amount: total,
        payee: input.payee,
        merchantId: input.merchantId,
        note: input.note,
        paidByMemberId: memberId,
        source: options.source ?? "typed",
        receiptFile: options.receiptFile ?? null,
      },
    });
    await writeParts(tx, created.id, memberId, parts, []);
    if (input.learnAlias === true && input.merchantId !== null) {
      await learnAlias(tx, input.merchantId, memberId, input.payee);
    }
    const row = await tx.budgetEntry.findUniqueOrThrow({
      where: { id: created.id },
      include: WITH_SHARES,
    });
    await publishChange(tx, ["budget_entry"], [row.id]);
    return { entry: await withTies(tx, row, memberId, memberId), created: true };
  });
}

/**
 * Changes a transaction's day, total, payee, merchant, note, parts, category, or split; the payer's alone.
 *
 * - **Parts given:** they replace the bill's, each with its own split.
 * - **The shorthand** (a category, a split, or a new total without parts): the bill becomes one part. A new total
 *   without a new split keeps the others' shares, added up across the parts, and gives the payer the rest. A new total
 *   alone on a bill in several categories is refused, since how it divides isn't said.
 * - **Neither:** the parts and shares stay as they are, so a change to the day, payee, merchant, or memo touches none.
 *
 * @param db - The database.
 * @param principal - The payer.
 * @param id - The transaction.
 * @param patch - What changes, set rather than added to.
 * @returns It as the payer's budget sees it.
 * @throws As budgetMember; NotFoundError for an unknown or deleted transaction, or one with no share in the caller's
 *   budget; ForbiddenError `payer_only` for someone with a share who didn't pay; NotFoundError for an unknown category;
 *   ValidationFailedError `archived_category`, `unknown_merchant`, `parts_total` for a total alone on a bill in several
 *   categories, or as {@link planParts}.
 * Side effects: writes `budget_entry`, its parts, and their shares, the other adults' too; publishes a `budget_entry`
 *   notice.
 */
export async function updateBudgetEntry(
  db: Db,
  principal: Principal,
  id: string,
  patch: BudgetEntryPatch,
): Promise<BudgetEntry> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    const before = await lockEntry(tx, id, memberId);
    if (patch.merchantId != null) await checkMerchant(tx, patch.merchantId);
    const total = patch.amount === undefined ? before.amount : BigInt(patch.amount);
    const touchesParts =
      patch.amount !== undefined ||
      patch.categoryId !== undefined ||
      patch.split !== undefined ||
      patch.parts !== undefined;
    if (touchesParts) {
      const current = before.parts.map((part) => ({
        categoryId: part.categoryId,
        shares: part.shares,
      }));
      const parts = await planParts(
        tx,
        memberId,
        total,
        patch.parts === undefined
          ? shorthandOf(before, memberId, patch, total)
          : { parts: patch.parts },
        current,
      );
      await writeParts(tx, id, memberId, parts, before.parts);
      await untieWrongKind(tx, id);
    }
    const merchantId = patch.merchantId === undefined ? before.merchantId : patch.merchantId;
    if (patch.learnAlias === true && merchantId !== null) {
      await learnAlias(
        tx,
        merchantId,
        memberId,
        patch.payee === undefined ? before.payee : patch.payee,
      );
    }
    const row = await tx.budgetEntry.update({
      where: { id },
      include: WITH_SHARES,
      data: {
        date: patch.date === undefined ? undefined : fromPlainDate(patch.date),
        amount: patch.amount === undefined ? undefined : total,
        payee: patch.payee,
        merchantId: patch.merchantId,
        note: patch.note,
      },
    });
    await publishChange(tx, ["budget_entry"], [before.id]);
    return withTies(tx, row, memberId, memberId);
  });
}

/**
 * The one part a change's shorthand makes: its category (else the first part's), and its split (else the others'
 * shares as they are, added up across the parts, the payer taking what's left of the total).
 *
 * @param before - The transaction as it is.
 * @param payerId - The payer.
 * @param patch - The change.
 * @param total - The total after it.
 * @returns The shorthand, for {@link planParts}.
 * @throws ValidationFailedError `parts_total` for a new total alone on a bill in several categories.
 */
function shorthandOf(
  before: EntryRow,
  payerId: string,
  patch: BudgetEntryPatch,
  total: bigint,
): PartsInput {
  if (before.parts.length > 1 && patch.categoryId === undefined && patch.split === undefined) {
    throw new ValidationFailedError(
      "Give the parts with a new total for a bill in several categories.",
      "parts_total",
    );
  }
  const others = new Map<string, bigint>();
  for (const share of before.shares) {
    if (share.memberId === payerId) continue;
    others.set(share.memberId, (others.get(share.memberId) ?? 0n) + share.amount);
  }
  const theirs = [...others.values()].reduce((sum, amount) => sum + amount, 0n);
  return {
    categoryId: patch.categoryId ?? before.parts[0]?.categoryId ?? "",
    split: patch.split ?? [
      ...[...others].map(([memberId, amount]) => ({ memberId, amount: Number(amount) })),
      { memberId: payerId, amount: Number(total - theirs) },
    ],
  };
}

/**
 * Deletes a transaction softly; the payer's alone. One already deleted stays so, so a replay changes nothing.
 *
 * @param db - The database.
 * @param principal - The payer.
 * @param id - The transaction.
 * @throws As {@link updateBudgetEntry}, but a deleted transaction is no error.
 * Side effects: sets `budget_entry.deleted_at`, which the purge removes after 30 days; publishes a `budget_entry`
 *   notice; unties it from the other side of a tie (BUD-10).
 */
export async function deleteBudgetEntry(db: Db, principal: Principal, id: string): Promise<void> {
  const memberId = await budgetMember(db, principal);
  await db.$transaction(async (tx) => {
    const before = await lockEntry(tx, id, memberId, { deleted: true });
    if (before.deletedAt !== null) return;
    // Deleting either side of a tie unties it (BUD-10), so the other counts in full again.
    await tx.budgetTie.deleteMany({ where: { OR: [{ incomeId: id }, { expenseId: id }] } });
    await tx.budgetEntry.update({ where: { id }, data: { deletedAt: fromInstant(nowInstant()) } });
    await publishChange(tx, ["budget_entry"], [id]);
  });
}

/**
 * A month's transactions in a budget, through the shares that count in it, newest day first.
 *
 * @param db - The database.
 * @param principal - The budget's owner or an adult it's shared with.
 * @param budgetId - The budget.
 * @param query - The month, and optionally a category and words to find in the payee or note.
 * @returns The transactions, each with its share in this budget.
 * @throws As budgetAccess: ForbiddenError, ConflictError `budget_off`, NotFoundError.
 */
export async function listBudgetEntries(
  db: Db,
  principal: Principal,
  budgetId: string,
  query: BudgetEntriesQuery,
): Promise<BudgetEntry[]> {
  const { ownerId } = await budgetAccess(db, principal, budgetId);
  const reader = principal.kind === "user" ? principal.memberId : null;
  const first = query.month.toPlainDate({ day: 1 });
  const words = query.q;
  const rows = await db.budgetEntry.findMany({
    where: {
      deletedAt: null,
      date: { gte: fromPlainDate(first), lt: fromPlainDate(first.add({ months: 1 })) },
      shares: {
        some: {
          memberId: ownerId,
          ...(query.category === undefined ? {} : { categoryId: query.category }),
        },
      },
      ...(words === undefined
        ? {}
        : {
            OR: [
              { payee: { contains: words, mode: "insensitive" } },
              { note: { contains: words, mode: "insensitive" } },
            ],
          }),
    },
    include: WITH_SHARES,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  // Ties show only on the owner's own payments (BUD-10), so only theirs are looked up.
  const ties = await tiesAround(
    db,
    rows.filter((row) => tieShows(ownerId, row.paidByMemberId)).map((row) => row.id),
  );
  return rows.map((row) => toEntry(row, ownerId, reader, ties.get(row.id) ?? []));
}

/**
 * Reads a transaction under its row lock, for its payer.
 *
 * @param tx - The transaction.
 * @param id - The transaction's id.
 * @param memberId - Who is changing it.
 * @param options - Whether a deleted one is answered rather than refused.
 * @param options.deleted - True to answer a deleted transaction, as a repeated delete wants.
 * @returns Its row.
 * @throws NotFoundError for an unknown transaction, a deleted one (unless asked for), or one with no share in the
 *   caller's budget; ForbiddenError `payer_only` for someone with a share who didn't pay.
 */
export async function lockEntry(
  tx: Tx,
  id: string,
  memberId: string,
  options: { deleted?: boolean } = {},
): Promise<EntryRow> {
  await tx.$queryRaw`SELECT "id" FROM "budget_entry" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const row = await tx.budgetEntry.findUnique({ where: { id }, include: WITH_SHARES });
  const theirs = row?.shares.some((share) => share.memberId === memberId) === true;
  if (row === null || !theirs || (row.deletedAt !== null && options.deleted !== true)) {
    throw new NotFoundError("There is no such transaction.");
  }
  if (row.paidByMemberId !== memberId) {
    throw new ForbiddenError("Only the one who paid changes a transaction.", "payer_only");
  }
  return row;
}

/**
 * A transaction's kind, from its parts' categories, which are all of one kind (BUD-9).
 *
 * @param tx - The transaction.
 * @param id - The transaction's id.
 * @returns `income` or `expense`, or null for one without parts.
 */
export async function entryKind(tx: Tx, id: string): Promise<BudgetCategoryKind | null> {
  const parts = await tx.budgetEntryPart.findMany({
    where: { entryId: id },
    select: { category: { select: { kind: true } } },
  });
  return parts[0]?.category.kind ?? null;
}

/**
 * Unties a transaction whose parts changed kind (BUD-10): an income tied to an expense stops paying it back once it's
 * an expense, and an expense stops being paid back once it's income.
 *
 * @param tx - The transaction.
 * @param id - The transaction's id.
 * Side effects: deletes its ties as the side it no longer is.
 */
async function untieWrongKind(tx: Tx, id: string): Promise<void> {
  const kind = await entryKind(tx, id);
  if (kind !== "income") await tx.budgetTie.deleteMany({ where: { incomeId: id } });
  if (kind !== "expense") await tx.budgetTie.deleteMany({ where: { expenseId: id } });
}

/**
 * Reads a transaction as one adult's budget sees it, after a write.
 *
 * @param tx - The transaction.
 * @param id - The transaction's id.
 * @param memberId - The adult.
 * @returns It, with their share.
 */
export async function readEntry(tx: Tx, id: string, memberId: string): Promise<BudgetEntry> {
  const row = await tx.budgetEntry.findUniqueOrThrow({ where: { id }, include: WITH_SHARES });
  return withTies(tx, row, memberId, memberId);
}

/**
 * Checks a category can take a transaction.
 *
 * @param tx - The transaction.
 * @param categoryId - The category.
 * @param archivedToo - True when an archived one may stay, as a change that doesn't touch the category allows.
 * @returns Its kind.
 * @throws NotFoundError for an unknown category; ValidationFailedError `archived_category`.
 */
export async function checkCategory(
  tx: Tx,
  categoryId: string,
  archivedToo = false,
): Promise<BudgetCategoryKind> {
  const category = await tx.budgetCategory.findUnique({ where: { id: categoryId } });
  if (category === null) throw new NotFoundError("There is no such category.");
  if (category.archivedAt !== null && !archivedToo) {
    throw new ValidationFailedError("That category is archived.", "archived_category");
  }
  return category.kind;
}

/**
 * Checks a bill's parts and plans each one's shares (BUD-9): the parts add up to the total, each with its sign, in
 * categories of one kind; each part's split is checked as {@link planShares} checks a split.
 *
 * @param tx - The transaction.
 * @param payerId - Who paid.
 * @param total - The total, in minor units.
 * @param input - The parts, or the one-part shorthand.
 * @param current - The parts as they are, in order, whose categories an archived one may keep and whose shares' the
 *   others keep.
 * @returns The parts to keep, in the bill's order.
 * @throws NotFoundError for an unknown category; ValidationFailedError `parts_total` for parts that don't add up or go
 *   against the total's sign, `mixed_kinds` for income with spending, `archived_category`, or as {@link planShares}.
 */
export async function planParts(
  tx: Tx,
  payerId: string,
  total: bigint,
  input: PartsInput,
  current: readonly {
    readonly categoryId: string;
    readonly shares: readonly { memberId: string; categoryId: string }[];
  }[],
): Promise<PlannedPart[]> {
  const given = input.parts ?? [
    { categoryId: input.categoryId ?? "", amount: Number(total), split: input.split },
  ];
  const sum = given.reduce((all, part) => all + BigInt(part.amount), 0n);
  if (sum !== total || given.some((part) => BigInt(part.amount) * total <= 0n)) {
    throw new ValidationFailedError("The parts must add up to the total.", "parts_total");
  }
  const kinds: BudgetCategoryKind[] = [];
  for (const part of given) {
    // A category the bill already has may stay though it's been archived since, as a change that keeps it allows.
    const kept = current.some((before) => before.categoryId === part.categoryId);
    kinds.push(await checkCategory(tx, part.categoryId, kept));
  }
  if (new Set(kinds).size > 1) {
    throw new ValidationFailedError("A bill is spending or income, not both.", "mixed_kinds");
  }
  const planned: PlannedPart[] = [];
  for (const [index, part] of given.entries()) {
    const amount = BigInt(part.amount);
    const kind = kinds[index] ?? "expense";
    const shares = await planShares(
      tx,
      payerId,
      amount,
      part.categoryId,
      kind,
      part.split,
      current[index]?.shares ?? [],
    );
    planned.push({ categoryId: part.categoryId, amount, shares });
  }
  return planned;
}

/**
 * The rows a new transaction's parts and shares are, for writing in bulk (statement imports, repeats' copies).
 *
 * @param entryId - The transaction.
 * @param payerId - Who paid, who adds every share.
 * @param parts - The parts planned.
 * @returns The parts' and the shares' rows, with fresh ids.
 */
export function partRows(
  entryId: string,
  payerId: string,
  parts: readonly PlannedPart[],
): {
  readonly parts: Prisma.BudgetEntryPartCreateManyInput[];
  readonly shares: Prisma.BudgetShareCreateManyInput[];
} {
  const partRowsOut: Prisma.BudgetEntryPartCreateManyInput[] = [];
  const shareRows: Prisma.BudgetShareCreateManyInput[] = [];
  for (const [position, part] of parts.entries()) {
    const partId = uuidv7();
    partRowsOut.push({
      id: partId,
      entryId,
      position,
      categoryId: part.categoryId,
      amount: part.amount,
    });
    for (const share of part.shares) {
      shareRows.push({ ...share, entryId, partId, addedByMemberId: payerId });
    }
  }
  return { parts: partRowsOut, shares: shareRows };
}

/**
 * Writes a transaction's parts as planned: a part at a place it had keeps its row and its shares' (so a share's id and
 * its adult's category survive the change), parts past the new last go with their shares, and new ones are added.
 *
 * @param tx - The transaction.
 * @param entryId - The transaction's id.
 * @param payerId - Who paid, who adds any new share.
 * @param parts - The parts planned.
 * @param existing - The parts as they are.
 * Side effects: writes `budget_entry_part` and `budget_share` rows.
 */
async function writeParts(
  tx: Tx,
  entryId: string,
  payerId: string,
  parts: readonly PlannedPart[],
  existing: readonly { id: string; position: number }[],
): Promise<void> {
  await tx.budgetEntryPart.deleteMany({ where: { entryId, position: { gte: parts.length } } });
  for (const [position, part] of parts.entries()) {
    const before = existing.find((candidate) => candidate.position === position);
    if (before === undefined) {
      const rows = partRows(entryId, payerId, [part]);
      await tx.budgetEntryPart.createMany({
        data: rows.parts.map((row) => ({ ...row, position })),
      });
      await tx.budgetShare.createMany({ data: rows.shares });
      continue;
    }
    await tx.budgetEntryPart.update({
      where: { id: before.id },
      data: { categoryId: part.categoryId, amount: part.amount },
    });
    await tx.budgetShare.deleteMany({
      where: { partId: before.id, memberId: { notIn: part.shares.map((share) => share.memberId) } },
    });
    for (const share of part.shares) {
      await tx.budgetShare.upsert({
        where: { partId_memberId: { partId: before.id, memberId: share.memberId } },
        create: { entryId, partId: before.id, ...share, addedByMemberId: payerId },
        update: { amount: share.amount, categoryId: share.categoryId },
      });
    }
  }
}

/**
 * Checks a split and plans its shares (BUD-4): the payer always has one, the parts add up to the total, each with the
 * total's sign or zero, between the household's active adults, and never on income.
 *
 * @param tx - The transaction.
 * @param payerId - Who paid.
 * @param total - The total, in minor units.
 * @param categoryId - The payer's category.
 * @param kind - Its kind.
 * @param split - Each adult's part; none means the whole is the payer's.
 * @param current - The shares as they are, whose categories the others keep.
 * @returns The shares to keep, the payer's first.
 * @throws ValidationFailedError `shares_total` for parts that don't add up, repeat an adult, or go against the total's
 *   sign; `not_an_adult` for someone who isn't an active adult or admin; `income_not_split` for income split at all.
 */
export async function planShares(
  tx: Tx,
  payerId: string,
  total: bigint,
  categoryId: string,
  kind: BudgetCategoryKind,
  split: readonly BudgetSplitPart[] | undefined,
  current: readonly { memberId: string; categoryId: string }[],
): Promise<PlannedShare[]> {
  const parts = split ?? [{ memberId: payerId, amount: Number(total) }];
  const others = parts.filter((part) => part.memberId !== payerId);
  const payers = parts.find((part) => part.memberId === payerId)?.amount ?? 0;
  const ids = new Set(parts.map((part) => part.memberId));
  const sum = parts.reduce((all, part) => all + BigInt(part.amount), 0n);
  const against = parts.some((part) => BigInt(part.amount) * total < 0n);
  if (ids.size !== parts.length || sum !== total || against) {
    throw new ValidationFailedError("The shares must add up to the total.", "shares_total");
  }
  if (others.length > 0 && kind === "income") {
    throw new ValidationFailedError("Income isn't split.", "income_not_split");
  }
  const adults = await tx.member.count({
    where: {
      id: { in: others.map((part) => part.memberId) },
      active: true,
      role: { in: ["admin", "adult"] },
    },
  });
  if (adults !== others.length) {
    throw new ValidationFailedError("A cost is split between adults only.", "not_an_adult");
  }
  return [
    { memberId: payerId, amount: BigInt(payers), categoryId },
    ...others.map((part) => ({
      memberId: part.memberId,
      amount: BigInt(part.amount),
      categoryId:
        current.find((share) => share.memberId === part.memberId)?.categoryId ?? categoryId,
    })),
  ];
}

/**
 * A transaction as one budget sees it: the total, day, payee, and merchant, its parts each with that budget's share of
 * it, and every adult's share of each part for the payer alone, since someone a cost is split with sees their own
 * shares and not the others' (BUD-4). The older `share` and `split` give the whole, for the bundles from before parts.
 *
 * @param row - The row, with its parts and shares.
 * @param memberId - Whose budget it's read for.
 * @param reader - Who is reading it, for the splits; null for nobody in particular.
 * @param ties - Its ties, as `tiesAround` works them out; shown only in the payer's own budget (BUD-10).
 * @returns The transaction, with that budget's shares.
 * @throws Error for a transaction without shares, which the writes never leave.
 */
function toEntry(
  row: EntryRow,
  memberId: string,
  reader: string | null,
  ties: readonly EntryTie[],
): BudgetEntry {
  const payer = reader === row.paidByMemberId;
  // The payer's part first, then the others in a fixed order, so a split reads the same each time.
  const ordered = (shares: readonly Share[]) =>
    [...shares].sort(
      (a, b) =>
        Number(b.memberId === row.paidByMemberId) - Number(a.memberId === row.paidByMemberId) ||
        a.memberId.localeCompare(b.memberId),
    );
  const parts = row.parts.map((part) => {
    const share = part.shares.find((candidate) => candidate.memberId === memberId);
    return {
      id: part.id,
      categoryId: part.categoryId,
      amount: Number(part.amount),
      share: share === undefined ? null : toShare(share),
      split: payer
        ? ordered(part.shares).map((each) => ({
            memberId: each.memberId,
            amount: Number(each.amount),
          }))
        : null,
    };
  });
  const whole =
    wholeShare(parts.flatMap((part) => (part.share === null ? [] : [part.share]))) ??
    (row.shares[0] === undefined ? null : toShare(row.shares[0]));
  if (whole === null) throw new Error(`Transaction ${row.id} has no shares.`);
  // Ties show only in the payer's own budget, which holds both sides (BUD-10).
  const shows = tieShows(memberId, row.paidByMemberId);
  const side = (which: EntryTie["side"]) =>
    shows
      ? ties
          .filter((tie) => tie.side === which)
          .map((tie) => ({
            entryId: tie.entryId,
            payee: tie.payee,
            date: tie.date,
            amount: Number(tie.amount),
            otherTies: tie.otherTies,
          }))
      : [];
  const paysBack = side("paysBack");
  const paidBackBy = side("paidBackBy");
  const totals = new Map<string, number>();
  for (const share of row.shares) {
    totals.set(share.memberId, (totals.get(share.memberId) ?? 0) + Number(share.amount));
  }
  return {
    id: row.id,
    date: toPlainDate(row.date),
    amount: Number(row.amount),
    payee: row.payee,
    merchantId: row.merchantId,
    note: row.note,
    paidByMemberId: row.paidByMemberId,
    source: row.source,
    repeatId: row.repeatId,
    hasReceipt: row.receiptFile !== null,
    parts,
    share: whole,
    split: payer
      ? [...totals]
          .sort(
            ([a], [b]) =>
              Number(b === row.paidByMemberId) - Number(a === row.paidByMemberId) ||
              a.localeCompare(b),
          )
          .map(([id, amount]) => ({ memberId: id, amount }))
      : null,
    paysBackTies: paysBack,
    paidBackByTies: paidBackBy,
    // The first of each, for apps from before many-to-many, for one release.
    paysBack: paysBack[0] ?? null,
    paidBackBy: paidBackBy[0] ?? null,
  };
}

/**
 * A transaction as one budget sees it, with its ties looked up.
 *
 * @param db - The database, or the transaction a write holds.
 * @param row - The row, with its parts and shares.
 * @param memberId - Whose budget it's read for.
 * @param reader - Who is reading it.
 * @returns The transaction.
 */
async function withTies(
  db: Db | Tx,
  row: EntryRow,
  memberId: string,
  reader: string | null,
): Promise<BudgetEntry> {
  const ties = tieShows(memberId, row.paidByMemberId)
    ? await tiesAround(db, [row.id])
    : new Map<string, EntryTie[]>();
  return toEntry(row, memberId, reader, ties.get(row.id) ?? []);
}

type Share = EntryRow["shares"][number];

/**
 * A share on the wire.
 *
 * @param share - Its row.
 * @returns The share.
 */
function toShare(share: Share): BudgetEntry["share"] {
  return {
    id: share.id,
    memberId: share.memberId,
    categoryId: share.categoryId,
    amount: Number(share.amount),
    addedByMemberId: share.addedByMemberId,
  };
}
