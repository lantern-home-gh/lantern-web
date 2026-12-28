// person-chips.tsx: To-dos' person chips: Everyone, then each member with their avatar, one chosen at a time, the
// chosen member's chip in their colour.
"use client";

import { Chip } from "@/components/chip";
import { MemberAvatar } from "@/components/member-avatar";
import type { FilterMember } from "@/components/member-filter-chips";
import { cn } from "@/lib/utils";

export interface PersonChipsProps {
  /** Names the group for screen readers. */
  readonly label: string;
  readonly everyoneLabel: string;
  readonly members: readonly FilterMember[];
  /** The chosen member's id, or null for Everyone. */
  readonly selected: string | null;
  /** Called with a member's id, or null for Everyone; pressing the chosen member's chip again chooses Everyone. */
  readonly onSelect: (id: string | null) => void;
  readonly className?: string;
}

/**
 * The chips, in a group that scrolls sideways when there are many: Everyone first, then the members in their display
 * order. Unlike the calendar's member filter, one is chosen at a time.
 *
 * @returns The chip row.
 */
export function PersonChips({
  label,
  everyoneLabel,
  members,
  selected,
  onSelect,
  className,
}: PersonChipsProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex min-w-0 gap-2 overflow-x-auto pb-1", className)}
    >
      <Chip
        pressed={selected === null}
        onPressedChange={() => {
          onSelect(null);
        }}
        className="shrink-0"
      >
        {everyoneLabel}
      </Chip>
      {members.map((member) => (
        <Chip
          key={member.id}
          pressed={selected === member.id}
          onPressedChange={() => {
            onSelect(selected === member.id ? null : member.id);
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
              className="data-[size=sm]:size-7"
            />
          }
          // The chosen member's chip takes their colours, as the member filter's visible ones do (SPEC 8.2).
          color={member.color}
          className="shrink-0"
        >
          {member.name}
        </Chip>
      ))}
    </div>
  );
}
