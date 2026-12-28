// split.ts: the day view's "split by member" (SPEC Section 8.4): one column per member with their events, and an
// everyone column for events that belong to none of them. A pure function, so the cases are unit-tested.

import type { Occurrence } from "@app/shared";

/** A member's column; `memberId` is `null` for the everyone column. */
export interface MemberColumn {
  readonly memberId: string | null;
  readonly occurrences: readonly Occurrence[];
}

/**
 * Splits occurrences into a column per member. An occurrence with several members is in each of their columns; one
 * that belongs to none of the given members (no members at all, or only members not listed, such as a filtered-out
 * or deactivated one) goes to the everyone column, which is last and present only when needed.
 *
 * @param occurrences - The day's occurrences, in display order.
 * @param memberIds - The members to show, in display order.
 * @returns The columns, in that order.
 */
export function splitByMember(
  occurrences: readonly Occurrence[],
  memberIds: readonly string[],
): MemberColumn[] {
  const columns = memberIds.map((memberId) => ({
    memberId,
    occurrences: occurrences.filter((occurrence) => occurrence.memberIds.includes(memberId)),
  }));
  const everyone = occurrences.filter(
    (occurrence) => !occurrence.memberIds.some((id) => memberIds.includes(id)),
  );
  return everyone.length === 0 ? columns : [...columns, { memberId: null, occurrences: everyone }];
}
