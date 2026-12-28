// member-filter-chips.tsx: the row of member chips under the header (SPEC Sections 8.3 and 8.11): one Chip per member
// with their avatar, filled with the member's colour while they are visible.

// The row scrolls sideways when there are many, and a display's narrower header can show the avatars alone.

"use client";

import type { Member } from "@app/shared";
import { Chip } from "@/components/chip";
import { MemberAvatar } from "@/components/member-avatar";
import { cn } from "@/lib/utils";

/** What a chip needs of a member. */
export type FilterMember = Pick<
  Member,
  "id" | "name" | "color" | "avatarEmoji" | "avatarUrl" | "buddyId"
>;

export interface MemberFilterChipsProps {
  /** Names the group for screen readers. */
  readonly label: string;
  readonly members: readonly FilterMember[];
  /** The visible members' ids, or `null` while everyone is visible. */
  readonly visible: ReadonlySet<string> | null;
  readonly onToggle: (id: string) => void;
  /**
   * Avatars only on a display's narrower headers, with each name kept for screen readers: in portrait, and in
   * landscape under 1600 px wide (a 10-inch display). Its one row also holds the date, the clock, today's meals, a
   * countdown, the weather, and in portrait the lock, which leaves room there for one named chip.
   */
  readonly avatarsWhenNarrow?: boolean;
  readonly className?: string;
}

/** The chips, in the members' display order. */
export function MemberFilterChips({
  label,
  members,
  visible,
  onToggle,
  avatarsWhenNarrow = false,
  className,
}: MemberFilterChipsProps) {
  return (
    <div
      role="group"
      aria-label={label}
      // Negative margins let the row scroll edge to edge while the first chip lines up with the content.
      className={cn("-mx-4 flex gap-2 overflow-x-auto px-4 py-1", className)}
    >
      {members.map((member) => {
        const pressed = visible === null || visible.has(member.id);
        return (
          <Chip
            key={member.id}
            pressed={pressed}
            onPressedChange={() => {
              onToggle(member.id);
            }}
            leading={
              <MemberAvatar
                name={member.name}
                color={member.color}
                emoji={member.avatarEmoji}
                buddy={member.buddyId ?? null}
                photoUrl={member.avatarUrl}
                size="sm"
                decorative
                // A little larger than the small avatar, so the circle nearly fills the pill's height, as on the canvas.
                className={cn("data-[size=sm]:size-7", !pressed && "opacity-50")}
              />
            }
            // Member colour carries the meaning (SPEC Section 8.2): a visible member's chip takes their fill and ink,
            // which read at 4.5:1 together, outlined in their accent; a hidden member's is a white pill with a
            // hairline, muted, with a faded avatar.
            color={member.color}
            className={cn(
              // Relative, so a hidden name (sr-only, absolutely positioned) stays inside the chip, where the row's
              // scrolling clips it; otherwise a chip scrolled out of sight stretches the page.
              "relative shrink-0 text-text-muted",
              avatarsWhenNarrow && "portrait:pr-1 max-[1600px]:pr-1",
            )}
          >
            <span
              className={avatarsWhenNarrow ? "portrait:sr-only max-[1600px]:sr-only" : undefined}
            >
              {member.name}
            </span>
          </Chip>
        );
      })}
    </div>
  );
}
