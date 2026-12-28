// approvals.ts: the completions waiting for an adult's approval, oldest first, for the Chores screen's queue.

import type { ChoreApproval } from "@app/shared";
import type { Db } from "../db";
import { toInstant, toPlainDate } from "../db/dates";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * Every completion waiting for approval (CHR-1), of chores still live: a display leaves out those kept off displays,
 * as it does on its day (#535).
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`records.read`: not the contributor).
 * @returns The completions, oldest first.
 * @throws ForbiddenError.
 */
export async function listApprovals(db: Db, principal: Principal): Promise<ChoreApproval[]> {
  authorize(principal, "records.read");
  const onDisplay = principal.kind === "device" || principal.kind === "device-elevated";
  const rows = await db.choreCompletion.findMany({
    where: {
      status: "pending_approval",
      chore: { deletedAt: null, ...(onDisplay ? { showOnDisplay: true } : {}) },
    },
    include: { chore: true },
    orderBy: [{ completedAt: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => {
    const date = toPlainDate(row.occurrenceDate);
    return {
      choreId: row.choreId,
      key:
        row.occurrenceTime === null ? date.toString() : `${date.toString()}T${row.occurrenceTime}`,
      title: row.chore.title,
      emoji: row.chore.emoji,
      date,
      time: row.occurrenceTime,
      points: row.chore.points,
      memberId: row.memberId,
      completedAt: toInstant(row.completedAt),
    };
  });
}
