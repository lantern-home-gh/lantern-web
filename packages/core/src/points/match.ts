// match.ts: brings what one reference (a to-do, a routine run, a habit's day) has credited in the ledger to what it
// should have: its points with the member it's for now, and nothing with anyone else.

import type { Tx } from "../db";
import type { Principal } from "../principal";
import { appendPoints, type PointReason } from "./ledger";

/** What {@link matchCredits} is told. */
export interface CreditTarget {
  /** The reference's kind and id, as the ledger stores them. */
  readonly refType: string;
  readonly refId: string;
  /** Who should hold its points now, or `null` for nobody. */
  readonly memberId: string | null;
  /** How many points that member should hold for it; zero takes everyone's back. */
  readonly target: number;
  /** The reason for a credit; anything taken back is a `reversal`. */
  readonly reason: PointReason;
  /** A note for each entry written, such as a to-do's text. */
  readonly note?: string;
}

/**
 * Appends what it takes for a reference's credits to match: `target` for the member it's for, and every other member
 * who holds some of it brought back to zero. Matching by member, rather than summing only the current member's, is
 * what stops a reference paying twice once its routine or habit has passed to someone else: unticking took nothing
 * back from the member before, and ticking again paid the new one too (#1371).
 *
 * The caller serializes writes to the reference (a list's, routine's, or member's row lock), so the sums read here
 * can't move before the entries land. Entries are appended in member id order, so two references moving points
 * between the same two members lock their rows in the same order.
 *
 * @param tx - The caller's transaction.
 * @param principal - Who made the change, for the entries.
 * @param credit - The reference, who it's for, and how much.
 *
 * Side effects: appends `point_entry` rows (each locking its member's row).
 */
export async function matchCredits(
  tx: Tx,
  principal: Principal,
  credit: CreditTarget,
): Promise<void> {
  const given = new Map(
    (
      await tx.pointEntry.groupBy({
        by: ["memberId"],
        where: { refType: credit.refType, refId: credit.refId },
        _sum: { delta: true },
      })
    ).map((sum) => [sum.memberId, sum._sum.delta ?? 0]),
  );
  const wanted = new Map([...given.keys()].map((memberId) => [memberId, 0]));
  if (credit.memberId !== null) wanted.set(credit.memberId, credit.target);
  for (const [memberId, want] of [...wanted].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const delta = want - (given.get(memberId) ?? 0);
    if (delta !== 0) {
      await appendPoints(tx, principal, {
        memberId,
        delta,
        reason: delta > 0 ? credit.reason : "reversal",
        refType: credit.refType,
        refId: credit.refId,
        ...(credit.note === undefined ? {} : { note: credit.note }),
      });
    }
  }
}

/**
 * What a reference has credited in all, across every member.
 *
 * @param tx - The caller's transaction.
 * @param refType - The reference's kind.
 * @param refId - Its id.
 * @returns The net of its entries.
 */
export async function creditedFor(tx: Tx, refType: string, refId: string): Promise<number> {
  return (
    (await tx.pointEntry.aggregate({ where: { refType, refId }, _sum: { delta: true } }))._sum
      .delta ?? 0
  );
}
