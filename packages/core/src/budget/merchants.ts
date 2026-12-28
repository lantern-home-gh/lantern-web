// merchants.ts: the household's merchants: listed, added, renamed, archived, merged, their typed patterns and
// proportions set, and each adult's own split; matched against a statement line's payee for the import check.

// docs/decisions/1826-merchants.md. Every write takes one household-wide lock (MERCHANT_LOCK), so a name or a pattern
// is checked and written without another write slipping between. Nothing answered here says whether or how much anyone
// spent with a merchant: no counts, no totals, a merge's answer the merchant kept, and an archive alike either way.

import {
  budgetMerchantSplitSchema,
  largestPart,
  matchMerchant,
  normalizePayee,
  nowInstant,
  proportionsProblem,
  type BudgetMerchant,
  type BudgetMerchantFiling,
  type BudgetMerchantPart,
  type BudgetMerchantPatch,
  type BudgetMerchantPattern,
  type BudgetMerchantSplit,
  type NewBudgetMerchant,
} from "@app/shared";
import { recordAudit } from "../audit";
import { compileRule } from "../calendar/rules";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { checkCategory } from "./entries";
import { MERCHANT_LOCK } from "./merchant-check";

const WITH_ALL = {
  aliases: { orderBy: [{ kind: "asc" }, { createdAt: "asc" }] },
  parts: true,
  preferences: true,
} as const satisfies Prisma.BudgetMerchantInclude;

type MerchantRow = Prisma.BudgetMerchantGetPayload<{ include: typeof WITH_ALL }>;

/**
 * The household's merchants, archived ones too, by name, as the caller sees them.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @returns The merchants.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`.
 */
export async function listMerchants(db: Db, principal: Principal): Promise<BudgetMerchant[]> {
  const memberId = await budgetMember(db, principal);
  const rows = await db.budgetMerchant.findMany({ include: WITH_ALL, orderBy: { nameKey: "asc" } });
  return rows.map((row) => toMerchant(row, memberId));
}

/**
 * Adds a merchant, with its typed patterns, proportions, and the caller's split if given.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param input - The merchant.
 * @returns It, as the caller sees it.
 * @throws As budgetMember; ConflictError `merchant_exists` for a name another merchant has, ignoring case, archived or
 *   not, or `alias_exists` for a pattern another merchant has; ValidationFailedError `invalid_pattern`, as
 *   {@link checkParts}, or `not_an_adult` for a split with someone who isn't another active adult.
 * Side effects: writes `budget_merchant` and its aliases, parts, and the caller's preference; audits
 *   `budget.merchant.create`; publishes a `budget` notice.
 */
export async function createMerchant(
  db: Db,
  principal: Principal,
  input: NewBudgetMerchant,
): Promise<BudgetMerchant> {
  const memberId = await budgetMember(db, principal);
  checkPatterns(input.patterns);
  return db.$transaction(async (tx) => {
    await lockMerchants(tx);
    await checkName(tx, input.name, null);
    await checkParts(tx, input.parts);
    await checkSplit(tx, memberId, input.split);
    const row = await tx.budgetMerchant.create({
      data: { name: input.name, nameKey: keyOf(input.name) },
    });
    await writePatterns(tx, row.id, memberId, input.patterns);
    await writeParts(tx, row.id, input.parts);
    if (input.split !== null) await writeSplit(tx, row.id, memberId, input.split);
    await recordAudit(tx, {
      principal,
      action: "budget.merchant.create",
      entity: "budget_merchant",
      entityId: row.id,
      diff: { name: input.name, patterns: input.patterns, parts: input.parts },
    });
    await publishChange(tx, ["budget"], [row.id]);
    return toMerchant(await readMerchant(tx, row.id), memberId);
  });
}

/**
 * Renames a merchant, archives it or brings it back, or replaces its typed patterns or its proportions.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param id - The merchant.
 * @param patch - What changes.
 * @returns It, as the caller sees it.
 * @throws As {@link createMerchant}; NotFoundError for an unknown merchant.
 * Side effects: writes `budget_merchant` and its aliases or parts; audits `budget.merchant.update`, `.archive`, or
 *   `.restore`; publishes a `budget` notice.
 */
export async function updateMerchant(
  db: Db,
  principal: Principal,
  id: string,
  patch: BudgetMerchantPatch,
): Promise<BudgetMerchant> {
  const memberId = await budgetMember(db, principal);
  if (patch.patterns !== undefined) checkPatterns(patch.patterns);
  return db.$transaction(async (tx) => {
    await lockMerchants(tx);
    const before = await readMerchant(tx, id);
    if (patch.name !== undefined) await checkName(tx, patch.name, id);
    if (patch.parts !== undefined) await checkParts(tx, patch.parts);
    await tx.budgetMerchant.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name, nameKey: keyOf(patch.name) }),
        ...(patch.archived === undefined
          ? {}
          : {
              archivedAt: patch.archived ? (before.archivedAt ?? fromInstant(nowInstant())) : null,
            }),
      },
    });
    if (patch.patterns !== undefined) {
      await tx.budgetMerchantAlias.deleteMany({ where: { merchantId: id, learned: false } });
      await writePatterns(tx, id, memberId, patch.patterns);
    }
    if (patch.parts !== undefined) {
      await tx.budgetMerchantPart.deleteMany({ where: { merchantId: id } });
      await writeParts(tx, id, patch.parts);
    }
    const archivedNow =
      patch.archived !== undefined && patch.archived !== (before.archivedAt !== null);
    await recordAudit(tx, {
      principal,
      action: archivedNow
        ? patch.archived === true
          ? "budget.merchant.archive"
          : "budget.merchant.restore"
        : "budget.merchant.update",
      entity: "budget_merchant",
      entityId: id,
      diff: { ...patch, name: patch.name ?? before.name },
    });
    await publishChange(tx, ["budget"], [id]);
    return toMerchant(await readMerchant(tx, id), memberId);
  });
}

/**
 * Sets the caller's own split for a merchant, which nobody else sees.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param id - The merchant.
 * @param split - Their split, null for none.
 * @returns The merchant, as the caller sees it.
 * @throws As budgetMember; NotFoundError for an unknown merchant; ValidationFailedError `not_an_adult`.
 * Side effects: writes or deletes the caller's `budget_merchant_preference`; publishes a `budget` notice. Not audited:
 *   it's a person's own setting, as payee rules were (#1246).
 */
export async function setMerchantSplit(
  db: Db,
  principal: Principal,
  id: string,
  split: BudgetMerchantSplit | null,
): Promise<BudgetMerchant> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    await readMerchant(tx, id);
    await checkSplit(tx, memberId, split);
    if (split === null) {
      await tx.budgetMerchantPreference.deleteMany({ where: { merchantId: id, memberId } });
    } else {
      await writeSplit(tx, id, memberId, split);
    }
    await publishChange(tx, ["budget"], [id]);
    return toMerchant(await readMerchant(tx, id), memberId);
  });
}

/**
 * Merges a merchant into another, which is kept: the aliases and every adult's transactions move to it; its
 * proportions stay, or the merged one's come over when it has none; each adult's split for the merged one moves where
 * they have none for the kept one; then the merged one goes.
 *
 * NOTE: both rows are locked FOR UPDATE, lower id first, after the household-wide lock, so a transaction written
 * naming either waits (its check takes the row FOR SHARE) and then finds the one kept or nothing. The answer is the
 * merchant kept, never how many transactions moved.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param id - The merchant merged away.
 * @param into - The merchant kept.
 * @returns The merchant kept, as the caller sees it.
 * @throws As budgetMember; NotFoundError for either unknown; ValidationFailedError `same_merchant` for one into itself.
 * Side effects: updates `budget_entry.merchant_id` across every budget, moves aliases, parts, and preferences, deletes
 *   the merged `budget_merchant` and its pairs; audits `budget.merchant.merge`; publishes `budget` and `budget_entry`
 *   notices.
 */
export async function mergeMerchant(
  db: Db,
  principal: Principal,
  id: string,
  into: string,
): Promise<BudgetMerchant> {
  const memberId = await budgetMember(db, principal);
  if (id === into) {
    throw new ValidationFailedError("A merchant can't be merged into itself.", "same_merchant");
  }
  return db.$transaction(async (tx) => {
    await lockMerchants(tx);
    const [first, second] = [id, into].sort();
    await tx.$queryRaw`SELECT "id" FROM "budget_merchant" WHERE "id" = ${first}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "budget_merchant" WHERE "id" = ${second}::uuid FOR UPDATE`;
    const from = await readMerchant(tx, id);
    const kept = await readMerchant(tx, into);
    await tx.budgetMerchantAlias.updateMany({
      where: { merchantId: id },
      data: { merchantId: into },
    });
    await tx.budgetEntry.updateMany({ where: { merchantId: id }, data: { merchantId: into } });
    if (kept.parts.length === 0 && from.parts.length > 0) {
      await writeParts(tx, into, from.parts);
    }
    const keptBy = new Set(kept.preferences.map((preference) => preference.memberId));
    for (const preference of from.preferences) {
      if (keptBy.has(preference.memberId)) continue;
      await tx.budgetMerchantPreference.create({
        data: {
          merchantId: into,
          memberId: preference.memberId,
          split: preference.split ?? Prisma.DbNull,
        },
      });
    }
    // Its parts, preferences, and pairs go with it (Cascade).
    await tx.budgetMerchant.delete({ where: { id } });
    await recordAudit(tx, {
      principal,
      action: "budget.merchant.merge",
      entity: "budget_merchant",
      entityId: into,
      diff: { from: from.name, fromId: id, into: kept.name },
    });
    await publishChange(tx, ["budget", "budget_entry"], [into]);
    return toMerchant(await readMerchant(tx, into), memberId);
  });
}

/** What the matcher answers for a line: the merchant it files with or suggests, or a new merchant's name. */
export interface LineMerchant {
  readonly filing: BudgetMerchantFiling | null;
  readonly newName: string | null;
}

/**
 * A matcher for the import check and receipts (BUD-7, BUD-8, BUD-9): the merchant a payee names through every live
 * merchant's aliases, learned ones included, whoever taught them (`matchMerchant` in @app/shared, with RE2 for
 * regexes), filed without asking for an alias and only suggested for a resemblance, with its largest live proportion's
 * category and the importer's own split; or, with no match, a new merchant's name from the payee. A proportion under
 * an archived category is passed over, since nothing new can be filed there.
 *
 * @param db - The database.
 * @param memberId - The importer.
 * @returns A function giving a line's merchant.
 */
export async function merchantMatcher(
  db: Db,
  memberId: string,
): Promise<(payee: string | null, note: string | null) => LineMerchant> {
  const rows = await db.budgetMerchant.findMany({
    where: { archivedAt: null },
    include: {
      aliases: true,
      parts: { include: { category: { select: { archivedAt: true } } } },
      preferences: { where: { memberId } },
    },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const compiled = new Map<string, (text: string) => boolean>();
  const compile = (pattern: string) => {
    let matches = compiled.get(pattern);
    if (matches === undefined) {
      // A pattern stored before RE2 refused it can't match; the rest still do.
      try {
        matches = compileRule({ pattern, matchType: "regex" });
      } catch {
        matches = () => false;
      }
      compiled.set(pattern, matches);
    }
    return matches;
  };
  const filing = (id: string, how: "alias" | "suggested"): BudgetMerchantFiling | null => {
    const row = byId.get(id);
    if (row === undefined) return null;
    const split = budgetMerchantSplitSchema.safeParse(row.preferences[0]?.split);
    return {
      id: row.id,
      name: row.name,
      how,
      categoryId: largestPart(row.parts.filter((part) => part.category.archivedAt === null)),
      parts: row.parts
        .filter((part) => part.category.archivedAt === null)
        .map((part) => ({ categoryId: part.categoryId, share: part.share }))
        .sort((a, b) => b.share - a.share),
      split: split.success ? split.data : null,
    };
  };
  return (payee, note) => {
    const match = matchMerchant(rows, payee, note, compile);
    if (match.kind === "alias") return { filing: filing(match.merchantId, "alias"), newName: null };
    if (match.kind === "suggested") {
      return { filing: filing(match.merchantId, "suggested"), newName: null };
    }
    return { filing: null, newName: match.kind === "new" ? match.name : null };
  };
}

/**
 * The pairs of merchants the household marked not the same (BUD-9, #1830), so the Merchants page doesn't offer them as
 * a merge again.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @returns Each pair, the lower id first.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`.
 */
export async function listMerchantPairs(
  db: Db,
  principal: Principal,
): Promise<{ merchantAId: string; merchantBId: string }[]> {
  await budgetMember(db, principal);
  return db.budgetMerchantPair.findMany({
    select: { merchantAId: true, merchantBId: true },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Marks two merchants not the same, so they aren't offered as a merge again; marking them twice changes nothing.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param ids - The two merchants.
 * @throws As budgetMember; NotFoundError for either unknown; ValidationFailedError `same_merchant` for one twice.
 * Side effects: writes a `budget_merchant_pair`; audits `budget.merchant.not_same`; publishes a `budget` notice.
 */
export async function markNotSame(
  db: Db,
  principal: Principal,
  ids: readonly [string, string],
): Promise<void> {
  const memberId = await budgetMember(db, principal);
  const [merchantAId, merchantBId] = [...ids].sort() as [string, string];
  if (merchantAId === merchantBId) {
    throw new ValidationFailedError("A merchant is itself.", "same_merchant");
  }
  await db.$transaction(async (tx) => {
    await lockMerchants(tx);
    const [a, b] = [await readMerchant(tx, merchantAId), await readMerchant(tx, merchantBId)];
    await tx.budgetMerchantPair.upsert({
      where: { merchantAId_merchantBId: { merchantAId, merchantBId } },
      create: { merchantAId, merchantBId, markedByMemberId: memberId },
      update: {},
    });
    await recordAudit(tx, {
      principal,
      action: "budget.merchant.not_same",
      entity: "budget_merchant",
      entityId: merchantAId,
      diff: { merchants: [a.name, b.name] },
    });
    await publishChange(tx, ["budget"], [merchantAId, merchantBId]);
  });
}

/**
 * Forgets an alias the caller learned (BUD-9, #1830): only their own learned ones, which only they see listed; a typed
 * pattern goes through the merchant's patterns instead. Anyone else's, or one that doesn't exist, answers as missing,
 * so it isn't told that another adult taught one.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param merchantId - The merchant.
 * @param aliasId - The alias.
 * @returns The merchant, as the caller sees it.
 * @throws As budgetMember; NotFoundError for an alias that isn't the caller's learned one on that merchant.
 * Side effects: deletes the `budget_merchant_alias`; publishes a `budget` notice. Not audited: it's a person's own
 *   setting, as learning it was.
 */
export async function forgetAlias(
  db: Db,
  principal: Principal,
  merchantId: string,
  aliasId: string,
): Promise<BudgetMerchant> {
  const memberId = await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    await lockMerchants(tx);
    const alias = await tx.budgetMerchantAlias.findUnique({ where: { id: aliasId } });
    if (alias?.merchantId !== merchantId || !alias.learned || alias.addedByMemberId !== memberId) {
      throw new NotFoundError("There is no such alias.");
    }
    await tx.budgetMerchantAlias.delete({ where: { id: aliasId } });
    await publishChange(tx, ["budget"], [merchantId]);
    return toMerchant(await readMerchant(tx, merchantId), memberId);
  });
}

/**
 * Removes archived merchants nothing names any more (BUD-9): archived for 30 days and named by no transaction,
 * deleted ones within their 30 days included. The daily purge runs it, so whether anyone's transaction named one is
 * never told by an archive.
 *
 * @param db - The database.
 * @param cutoff - Archived before this.
 * @returns How many went.
 * Side effects: deletes `budget_merchant` rows and theirs.
 */
export async function purgeArchivedMerchants(db: Db, cutoff: Date): Promise<number> {
  const removed = await db.budgetMerchant.deleteMany({
    where: { archivedAt: { lt: cutoff }, entries: { none: {} } },
  });
  return removed.count;
}

/**
 * Takes the household-wide merchant lock for the transaction.
 *
 * @param tx - The transaction.
 */
async function lockMerchants(tx: Tx): Promise<void> {
  // NOTE: executeRaw, since the lock function returns void, which a query can't read back.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${MERCHANT_LOCK}::bigint)`;
}

/**
 * A merchant with everything it holds.
 *
 * @param tx - The transaction.
 * @param id - The merchant.
 * @returns Its row.
 * @throws NotFoundError for one that doesn't exist.
 */
async function readMerchant(tx: Tx, id: string): Promise<MerchantRow> {
  const row = await tx.budgetMerchant.findUnique({ where: { id }, include: WITH_ALL });
  if (row === null) throw new NotFoundError("There is no such merchant.");
  return row;
}

/**
 * A name's key: names are unique ignoring case.
 *
 * @param name - The name.
 * @returns It lowercased.
 */
function keyOf(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Checks no other merchant has the name.
 *
 * @param tx - The transaction.
 * @param name - The name wanted.
 * @param id - The merchant being renamed, or null for a new one.
 * @throws ConflictError `merchant_exists`.
 */
async function checkName(tx: Tx, name: string, id: string | null): Promise<void> {
  const other = await tx.budgetMerchant.findUnique({ where: { nameKey: keyOf(name) } });
  if (other !== null && other.id !== id) {
    throw new ConflictError(
      other.archivedAt === null
        ? "Another merchant has that name."
        : "An archived merchant has that name; bring it back instead.",
      "merchant_exists",
    );
  }
}

/**
 * Checks typed patterns: a regular expression RE2 reads.
 *
 * @param patterns - The patterns.
 * @throws ValidationFailedError `invalid_pattern`.
 */
function checkPatterns(patterns: readonly BudgetMerchantPattern[]): void {
  for (const pattern of patterns) {
    if (pattern.kind === "regex") compileRule({ pattern: pattern.pattern, matchType: "regex" });
  }
}

/**
 * Checks proportions: categories that exist and aren't archived, each once, all one kind, adding up to 10,000.
 *
 * @param tx - The transaction.
 * @param parts - The proportions.
 * @throws NotFoundError for an unknown category; ValidationFailedError `archived_category`, `shares_total`,
 *   `repeated_category`, or `mixed_kinds`.
 */
async function checkParts(tx: Tx, parts: readonly BudgetMerchantPart[]): Promise<void> {
  const kinds = new Map<string, string>();
  for (const part of parts) kinds.set(part.categoryId, await checkCategory(tx, part.categoryId));
  const problem = proportionsProblem(parts, (categoryId) => kinds.get(categoryId));
  if (problem !== null) {
    throw new ValidationFailedError(
      "A merchant's proportions are each category once, of one kind, adding up to 100%.",
      problem,
    );
  }
}

/**
 * Checks a split is with other active adults.
 *
 * @param tx - The transaction.
 * @param memberId - Whose split it is.
 * @param split - The split, or null for none.
 * @throws ValidationFailedError `not_an_adult` for the adult themselves, someone repeated, or anyone who isn't an
 *   active adult or admin.
 */
async function checkSplit(
  tx: Tx,
  memberId: string,
  split: BudgetMerchantSplit | null,
): Promise<void> {
  if (split === null) return;
  const ids = new Set(split.others.map((other) => other.memberId));
  const adults = await tx.member.count({
    where: { id: { in: [...ids] }, active: true, role: { in: ["admin", "adult"] } },
  });
  if (ids.has(memberId) || ids.size !== split.others.length || adults !== ids.size) {
    throw new ValidationFailedError("A merchant splits with other adults only.", "not_an_adult");
  }
}

/**
 * Writes typed patterns as aliases: an exact one by its key; a pattern another merchant holds is refused.
 *
 * @param tx - The transaction.
 * @param merchantId - The merchant.
 * @param memberId - Who typed them.
 * @param patterns - The patterns.
 * @throws ConflictError `alias_exists`.
 * Side effects: writes `budget_merchant_alias` rows.
 */
async function writePatterns(
  tx: Tx,
  merchantId: string,
  memberId: string,
  patterns: readonly BudgetMerchantPattern[],
): Promise<void> {
  const seen = new Set<string>();
  for (const typed of patterns) {
    const pattern = typed.kind === "exact" ? normalizePayee(typed.pattern) : typed.pattern;
    const key = `${typed.kind}:${typed.kind === "regex" ? pattern : pattern.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // A `contains` pattern is words, so "Tesco" and "tesco" are the same one.
    const other = await tx.budgetMerchantAlias.findFirst({
      where: {
        kind: typed.kind,
        merchantId: { not: merchantId },
        pattern: typed.kind === "contains" ? { equals: pattern, mode: "insensitive" } : pattern,
      },
    });
    if (other !== null) {
      throw new ConflictError("Another merchant has that pattern.", "alias_exists");
    }
    await tx.budgetMerchantAlias.upsert({
      where: { kind_pattern: { kind: typed.kind, pattern } },
      create: { merchantId, kind: typed.kind, pattern, addedByMemberId: memberId },
      update: { merchantId, learned: false },
    });
  }
}

/**
 * Writes proportions.
 *
 * @param tx - The transaction.
 * @param merchantId - The merchant.
 * @param parts - The proportions, checked.
 * Side effects: writes `budget_merchant_part` rows.
 */
async function writeParts(
  tx: Tx,
  merchantId: string,
  parts: readonly BudgetMerchantPart[],
): Promise<void> {
  if (parts.length === 0) return;
  await tx.budgetMerchantPart.createMany({
    data: parts.map((part) => ({ merchantId, categoryId: part.categoryId, share: part.share })),
  });
}

/**
 * Writes an adult's split for a merchant.
 *
 * @param tx - The transaction.
 * @param merchantId - The merchant.
 * @param memberId - The adult.
 * @param split - The split, checked.
 * Side effects: upserts their `budget_merchant_preference`.
 */
async function writeSplit(
  tx: Tx,
  merchantId: string,
  memberId: string,
  split: BudgetMerchantSplit,
): Promise<void> {
  await tx.budgetMerchantPreference.upsert({
    where: { merchantId_memberId: { merchantId, memberId } },
    create: { merchantId, memberId, split },
    update: { split },
  });
}

/**
 * A merchant as an adult sees it: every typed alias, the learned ones they taught, its proportions largest first,
 * and their own split.
 *
 * @param row - The row.
 * @param memberId - Who is reading.
 * @returns The merchant.
 */
function toMerchant(row: MerchantRow, memberId: string): BudgetMerchant {
  const own = row.preferences.find((preference) => preference.memberId === memberId);
  const split = own === undefined ? null : budgetMerchantSplitSchema.safeParse(own.split);
  return {
    id: row.id,
    name: row.name,
    archived: row.archivedAt !== null,
    aliases: row.aliases
      .filter((alias) => !alias.learned || alias.addedByMemberId === memberId)
      .map((alias) => ({
        id: alias.id,
        kind: alias.kind,
        pattern: alias.pattern,
        learned: alias.learned,
      })),
    parts: row.parts
      .map((part) => ({ categoryId: part.categoryId, share: part.share }))
      .sort((a, b) => b.share - a.share),
    split: split?.success === true ? split.data : null,
  };
}
