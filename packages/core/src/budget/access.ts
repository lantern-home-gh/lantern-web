// access.ts: who reads and writes which budget: an adult's own budget, made on first use, the budgets shared with
// them, and the list of adults they share theirs with.

// Every budget route goes through budgetAccess (or listBudgets for the list), so the rule lives in one place: the owner
// reads and writes, the active adults it's shared with read, and anyone else is told it doesn't exist (404, not 403),
// so a budget's existence isn't told. An admin has no special view (docs/decisions/1222-budget.md).

import type { BudgetSummary, BudgetsResponse } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { toInstant } from "../db/dates";
import { ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** What a person may do with a budget: write it as its owner, or read it as an adult it's shared with. */
export interface BudgetAccess {
  readonly budgetId: string;
  /** Whose budget it is. */
  readonly ownerId: string;
  readonly role: "owner" | "viewer";
}

/**
 * The members a budget can be shared with, or whose budget can be read: active adults and admins. A viewer who stops
 * being one loses the view at once, since every read filters by this, and gets it back if they become one again.
 */
const BUDGET_ADULT: Prisma.MemberWhereInput = { active: true, role: { in: ["admin", "adult"] } };

/**
 * Checks that the person may use the budget at all, and that it's on.
 *
 * @param db - The database.
 * @param principal - Who is asking.
 * @returns Their member's id.
 * @throws ForbiddenError for a child, the contributor, or any display, elevated or not (`budget.manage`);
 *   ConflictError `budget_off` while the household's budget is switched off.
 */
export async function budgetMember(db: Db, principal: Principal): Promise<string> {
  authorize(principal, "budget.manage");
  // NOTE: authorize already refuses every principal but a signed-in adult or admin; this narrows the type.
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("You can't do this.");
  }
  if (!(await getHouseholdSettings(db)).budget) {
    throw new ConflictError("The budget is switched off.", "budget_off");
  }
  return principal.memberId;
}

/**
 * Who may see budget data a person made, such as a receipt's spending (BUD-8): {@link budgetMember}'s answer, or null
 * where it would refuse, for reads that leave budget data out rather than fail.
 *
 * @param db - The database.
 * @param principal - Who is asking.
 * @returns Their member's id, or null for a child, the contributor, any display (elevated or not), or anyone while
 *   the budget is switched off.
 */
export async function budgetReader(db: Db, principal: Principal): Promise<string | null> {
  try {
    return await budgetMember(db, principal);
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof ConflictError) return null;
    throw error;
  }
}

/**
 * Decides what the person may do with one budget (BUD-1).
 *
 * @param db - The database.
 * @param principal - Who is asking.
 * @param budgetId - The budget.
 * @returns Its owner and the person's role: `owner`, or `viewer` when it's shared with them and its owner is still an
 *   active adult.
 * @throws As {@link budgetMember}; NotFoundError for a budget that doesn't exist or isn't theirs or shared with them.
 */
export async function budgetAccess(
  db: Db,
  principal: Principal,
  budgetId: string,
): Promise<BudgetAccess> {
  const memberId = await budgetMember(db, principal);
  const budget = await db.budget.findFirst({
    where: {
      id: budgetId,
      OR: [
        { memberId },
        { member: BUDGET_ADULT, viewers: { some: { memberId, member: BUDGET_ADULT } } },
      ],
    },
    select: { id: true, memberId: true },
  });
  if (budget === null) throw new NotFoundError("There is no such budget.");
  return {
    budgetId: budget.id,
    ownerId: budget.memberId,
    role: budget.memberId === memberId ? "owner" : "viewer",
  };
}

/**
 * The person's own budget, made the first time they open it.
 *
 * @param tx - The database or a transaction.
 * @param memberId - Whose.
 * @returns Its id.
 * Side effects: writes `budget` the first time; concurrent first opens make one, by the member's unique key.
 */
export async function ensureOwnBudget(tx: Db | Tx, memberId: string): Promise<string> {
  const budget = await tx.budget.upsert({
    where: { memberId },
    create: { memberId },
    update: {},
    select: { id: true },
  });
  return budget.id;
}

/**
 * The budgets a person may open: their own, made now if it's their first time, with the newest transaction they
 * entered themselves (#1821), then those shared with them.
 *
 * @param db - The database.
 * @param principal - Who is asking.
 * @returns Their own first, then the shared ones in the household's member order.
 * @throws As {@link budgetMember}.
 * Side effects: may write the person's own `budget`.
 */
export async function listBudgets(db: Db, principal: Principal): Promise<BudgetsResponse> {
  const memberId = await budgetMember(db, principal);
  await ensureOwnBudget(db, memberId);
  const rows = await db.budget.findMany({
    where: {
      OR: [
        { memberId },
        { member: BUDGET_ADULT, viewers: { some: { memberId, member: BUDGET_ADULT } } },
      ],
    },
    select: {
      id: true,
      memberId: true,
      viewers: { where: { member: BUDGET_ADULT }, select: { memberId: true } },
    },
    orderBy: [{ member: { sortOrder: "asc" } }, { id: "asc" }],
  });
  const last = await db.budgetEntry.findFirst({
    // A repeat's copy is added by the worker on its day, so nobody entered it.
    where: { paidByMemberId: memberId, deletedAt: null, source: { not: "repeat" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { createdAt: true, payee: true },
  });
  const lastEntry =
    last === null ? null : { enteredAt: toInstant(last.createdAt), payee: last.payee };
  const summaries = rows.map((row) =>
    row.memberId === memberId
      ? { ...toSummary(row, memberId), lastEntry }
      : toSummary(row, memberId),
  );
  return {
    budgets: [
      ...summaries.filter((budget) => budget.mine),
      ...summaries.filter((budget) => !budget.mine),
    ],
  };
}

/**
 * Shares the person's own budget, read only, with the adults named, in place of those before (BUD-1).
 *
 * @param db - The database.
 * @param principal - The budget's owner.
 * @param memberIds - The adults to share it with; none stops sharing it.
 * @returns The budget, with its viewers.
 * @throws As {@link budgetMember}; ValidationFailedError `own_budget` for the owner themselves, `not_an_adult` for
 *   anyone who isn't an active adult or admin.
 * Side effects: writes `budget_viewer` (and `budget` on first use); audits `budget.share`; publishes a `budget` notice.
 */
export async function setBudgetViewers(
  db: Db,
  principal: Principal,
  memberIds: readonly string[],
): Promise<BudgetSummary> {
  const memberId = await budgetMember(db, principal);
  const wanted = [...new Set(memberIds)];
  if (wanted.includes(memberId)) {
    throw new ValidationFailedError("Your own budget is already yours.", "own_budget");
  }
  return db.$transaction(async (tx) => {
    const adults = await tx.member.count({ where: { id: { in: wanted }, ...BUDGET_ADULT } });
    if (adults !== wanted.length) {
      throw new ValidationFailedError("A budget can be shared with adults only.", "not_an_adult");
    }
    const budgetId = await ensureOwnBudget(tx, memberId);
    await tx.budgetViewer.deleteMany({ where: { budgetId } });
    await tx.budgetViewer.createMany({
      data: wanted.map((viewer) => ({ budgetId, memberId: viewer })),
    });
    await recordAudit(tx, {
      principal,
      action: "budget.share",
      entity: "budget",
      entityId: budgetId,
      diff: { viewerIds: wanted },
    });
    await publishChange(tx, ["budget"], [budgetId]);
    return { id: budgetId, memberId, mine: true, viewerIds: [...wanted].sort() };
  });
}

/**
 * A budget row as the list gives it.
 *
 * @param row - The row, with its active adult viewers.
 * @param row.id - The budget's id.
 * @param row.memberId - Its owner.
 * @param row.viewers - The active adults it's shared with.
 * @param memberId - Who is asking.
 * @returns The summary; viewers only on the asker's own budget.
 */
function toSummary(
  row: { id: string; memberId: string; viewers: { memberId: string }[] },
  memberId: string,
): BudgetSummary {
  const mine = row.memberId === memberId;
  return {
    id: row.id,
    memberId: row.memberId,
    mine,
    viewerIds: mine ? row.viewers.map((viewer) => viewer.memberId).sort() : [],
  };
}
