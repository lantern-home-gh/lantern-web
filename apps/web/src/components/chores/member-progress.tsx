// member-progress.tsx: each member's day of chores in a few words, for a display's Today panel: their avatar and name,
// their next chore, and a progress ring of done against due.

import type { Member } from "@app/shared";
import { MemberAvatar } from "@/components/member-avatar";
import { ProgressRing } from "./progress-ring";

/** A member's row. */
export interface MemberProgressRow {
  readonly member: Member;
  readonly done: number;
  readonly total: number;
  /** What the caption says: their next chore, all done, or nothing today. */
  readonly caption: string;
  /** The ring in words: "3 of 5 done". */
  readonly label: string;
}

/**
 * The list: a row per member, the ring in their accent. Home's chores card heads each member's chores with a
 * `MemberHeading` instead.
 *
 * @param props - The rows.
 * @param props.rows - In the household's order.
 */
export function MemberProgress({ rows }: { readonly rows: readonly MemberProgressRow[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.member.id}>
          <div className="flex items-center gap-3">
            <MemberAvatar
              name={row.member.name}
              color={row.member.color}
              emoji={row.member.avatarEmoji}
              buddy={row.member.buddyId ?? null}
              photoUrl={row.member.avatarUrl}
              size="sm"
              decorative
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body font-bold">{row.member.name}</span>
              <span className="truncate text-caption text-text-muted">{row.caption}</span>
            </span>
            <span style={{ color: `var(--member-${row.member.color}-accent)` }}>
              <ProgressRing
                done={row.done}
                total={row.total}
                label={row.label}
                className="size-12"
              />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
