// categories.ts: the household's budget categories, one list every budget files under: listed, added, renamed,
// reordered, archived, and deleted while nothing is filed under them.

// The list is the household's, not one adult's, so a split share can be filed in either budget (BUD-2), and any adult
// may change it. A category with transactions is archived rather than deleted, so no budget's past changes.

import {
  budgetIconSchema,
  nowInstant,
  type BudgetCategory,
  type BudgetCategoryCreate,
  type BudgetCategoryDeleteResponse,
  type BudgetCategoryPatch,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { NotFoundError } from "../errors";
import type { BudgetCategory as CategoryRow, BudgetCategoryKind } from "../generated/prisma/client";
import type { Principal } from "../principal";
import { budgetMember } from "./access";

/**
 * Every category, archived ones too: income first, then expenses, each kind in its order.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @returns The categories.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`.
 */
export async function listBudgetCategories(
  db: Db,
  principal: Principal,
): Promise<BudgetCategory[]> {
  await budgetMember(db, principal);
  const rows = await db.budgetCategory.findMany({
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toCategory);
}

/**
 * Adds a category, last of its kind.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param input - Its kind, name, and icon (and an emoji, kept from before icons).
 * @returns The category.
 * @throws As {@link listBudgetCategories}.
 * Side effects: writes `budget_category`; audits `budget_category.create`; publishes a `budget` notice.
 */
export async function createBudgetCategory(
  db: Db,
  principal: Principal,
  input: BudgetCategoryCreate,
): Promise<BudgetCategory> {
  await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    const last = await tx.budgetCategory.aggregate({
      where: { kind: input.kind },
      _max: { sortOrder: true },
    });
    const row = await tx.budgetCategory.create({
      data: { ...input, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    });
    await recordAudit(tx, {
      principal,
      action: "budget_category.create",
      entity: "budget_category",
      entityId: row.id,
      diff: input,
    });
    await publishChange(tx, ["budget"], [row.id]);
    return toCategory(row);
  });
}

/**
 * Changes a category: its name, icon, position among its kind, whether it's archived, or whether the charts that
 * compare categories draw it (#1820).
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param id - The category.
 * @param patch - What changes.
 * @returns The category as it now is.
 * @throws As {@link listBudgetCategories}; NotFoundError for an unknown category.
 * Side effects: writes `budget_category` (the others of its kind too when it moves); audits `budget_category.update`;
 *   publishes a `budget` notice.
 */
export async function updateBudgetCategory(
  db: Db,
  principal: Principal,
  id: string,
  patch: BudgetCategoryPatch,
): Promise<BudgetCategory> {
  await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    const before = await lockCategory(tx, id);
    await tx.budgetCategory.update({
      where: { id },
      data: {
        name: patch.name,
        emoji: patch.emoji,
        icon: patch.icon,
        inCharts: patch.inCharts,
        ...(patch.archived === undefined
          ? {}
          : {
              archivedAt: patch.archived ? (before.archivedAt ?? fromInstant(nowInstant())) : null,
            }),
      },
    });
    if (patch.sortOrder !== undefined) await moveCategory(tx, id, before.kind, patch.sortOrder);
    await recordAudit(tx, {
      principal,
      action: "budget_category.update",
      entity: "budget_category",
      entityId: id,
      diff: patch,
    });
    await publishChange(tx, ["budget"], [id]);
    return toCategory(await tx.budgetCategory.findUniqueOrThrow({ where: { id } }));
  });
}

/**
 * Deletes a category nothing is filed under, with any plans for it; one with transactions is archived instead.
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param id - The category.
 * @returns Whether it was archived rather than deleted.
 * @throws As {@link listBudgetCategories}; NotFoundError for an unknown category.
 * Side effects: deletes `budget_category` and its `budget_plan` rows, or archives it; audits `budget_category.delete`
 *   or `budget_category.archive`; publishes a `budget` notice.
 */
export async function deleteBudgetCategory(
  db: Db,
  principal: Principal,
  id: string,
): Promise<BudgetCategoryDeleteResponse> {
  await budgetMember(db, principal);
  return db.$transaction(async (tx) => {
    const before = await lockCategory(tx, id);
    // Deleted transactions count too: they're the household's until purged, and their shares still name it.
    // So do a merchant's proportions (BUD-9): taking one category out of them would leave them short of 100%.
    const archived =
      (await tx.budgetShare.count({ where: { categoryId: id } })) > 0 ||
      (await tx.budgetEntryPart.count({ where: { categoryId: id } })) > 0 ||
      (await tx.budgetMerchantPart.count({ where: { categoryId: id } })) > 0;
    if (archived) {
      await tx.budgetCategory.update({
        where: { id },
        data: { archivedAt: before.archivedAt ?? fromInstant(nowInstant()) },
      });
    } else {
      await tx.budgetPlan.deleteMany({ where: { categoryId: id } });
      await tx.budgetCategory.delete({ where: { id } });
      await moveCategory(tx, null, before.kind, 0);
    }
    await recordAudit(tx, {
      principal,
      action: archived ? "budget_category.archive" : "budget_category.delete",
      entity: "budget_category",
      entityId: id,
      diff: { name: before.name },
    });
    await publishChange(tx, ["budget"], [id]);
    return { archived };
  });
}

/**
 * Reads a category under a row lock, so two changes to it run one after the other.
 *
 * @param tx - The transaction.
 * @param id - The category.
 * @returns Its row.
 * @throws NotFoundError for an unknown category.
 */
async function lockCategory(tx: Tx, id: string): Promise<CategoryRow> {
  await tx.$queryRaw`SELECT "id" FROM "budget_category" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const row = await tx.budgetCategory.findUnique({ where: { id } });
  if (row === null) throw new NotFoundError("There is no such category.");
  return row;
}

/**
 * Numbers a kind's categories from 0 again, with one moved to the position wanted.
 *
 * @param tx - The transaction.
 * @param id - The category to move, or null to renumber only (after a delete).
 * @param kind - Its kind.
 * @param position - Where it goes; past the end means last.
 * Side effects: writes the kind's `budget_category` rows whose position changes.
 */
async function moveCategory(
  tx: Tx,
  id: string | null,
  kind: BudgetCategoryKind,
  position: number,
): Promise<void> {
  const rows = await tx.budgetCategory.findMany({
    where: { kind },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, sortOrder: true },
  });
  const others = rows.filter((row) => row.id !== id);
  const ordered =
    id === null ? others : [...others.slice(0, position), { id }, ...others.slice(position)];
  for (const [sortOrder, row] of ordered.entries()) {
    const was = rows.find((candidate) => candidate.id === row.id)?.sortOrder;
    if (was !== sortOrder) {
      await tx.budgetCategory.update({ where: { id: row.id }, data: { sortOrder } });
    }
  }
}

/**
 * A category as the API returns it.
 *
 * @param row - The row.
 * @returns The category.
 */
function toCategory(row: CategoryRow): BudgetCategory {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    emoji: row.emoji,
    // A key the column holds that this version doesn't know reads as the default tag.
    icon: budgetIconSchema.safeParse(row.icon).data ?? null,
    sortOrder: row.sortOrder,
    archived: row.archivedAt !== null,
    inCharts: row.inCharts,
  };
}
