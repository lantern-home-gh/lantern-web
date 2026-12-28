// member-heading.tsx: a member's heading over their chores on Home's chores card, laid out as the card's ANYONE
// heading is: their small avatar, their name in small caps with how their day stands, and their progress ring.

import { MemberAvatar } from "@/components/member-avatar";
import type { MemberProgressRow } from "./member-progress";
import { ProgressRing } from "./progress-ring";

/**
 * The heading (DASH-1): one line, so it reads as a heading over the chores under it rather than as another chore. The
 * ring is in the member's accent; its label says the count in words.
 *
 * @param props - The member's row.
 * @param props.row - The member, their count, the caption ("All done!", "Next: Bins out"), and the ring's label.
 */
export function MemberHeading({ row }: { readonly row: MemberProgressRow }) {
  return (
    // The avatar centred in a slot as wide as a chore's icon, and the same gap, so the name starts where the titles do;
    // the ring in a box as wide as a chore's check, so they share one centre line (#715).
    <div className="flex items-center gap-3">
      <span className="flex w-8 shrink-0 justify-center">
        <MemberAvatar
          name={row.member.name}
          color={row.member.color}
          emoji={row.member.avatarEmoji}
          buddy={row.member.buddyId ?? null}
          photoUrl={row.member.avatarUrl}
          size="sm"
          decorative
        />
      </span>
      <h3 className="flex min-w-0 flex-1 items-baseline gap-1.5 text-caption text-text-muted">
        <span className="shrink-0 font-bold tracking-wide uppercase">{row.member.name}</span>
        <span aria-hidden>·</span>
        <span className="truncate">{row.caption}</span>
      </h3>
      <span
        className="flex size-10 shrink-0 items-center justify-center"
        style={{ color: `var(--member-${row.member.color}-accent)` }}
      >
        <ProgressRing
          done={row.done}
          total={row.total}
          label={row.label}
          className="size-9"
          tight
        />
      </span>
    </div>
  );
}
