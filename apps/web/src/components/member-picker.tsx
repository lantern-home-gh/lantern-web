// member-picker.tsx: the avatar-toggle member picker (SPEC Section 8.4): one pressable avatar per member, with the
// name under it, for choosing who an event is for.
"use client";

import type { Member } from "@app/shared";
import { MemberAvatar } from "@/components/member-avatar";
import { cn } from "@/lib/utils";

export interface MemberPickerProps {
  readonly label: string;
  readonly members: readonly Member[];
  readonly selected: readonly string[];
  readonly onChange: (selected: string[]) => void;
  readonly className?: string;
}

/** Avatar toggles, one per member; the chosen ones carry a ring and `aria-pressed`. */
export function MemberPicker({ label, members, selected, onChange, className }: MemberPickerProps) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {members.map((member) => {
        const pressed = selected.includes(member.id);
        return (
          <button
            key={member.id}
            type="button"
            aria-pressed={pressed}
            onClick={() => {
              onChange(
                pressed ? selected.filter((id) => id !== member.id) : [...selected, member.id],
              );
            }}
            data-slot="touch"
            className={cn(
              "flex w-14 flex-col items-center gap-1 rounded-lg p-1 text-caption",
              "focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-2",
              // The label keeps full contrast (WCAG 2.2 AA); only the avatar is dimmed when not selected. A chosen
              // name is extra-bold, as on the design canvas, so the choice doesn't rest on the ring alone.
              pressed ? "font-extrabold text-text" : "font-semibold text-text-muted",
            )}
          >
            <MemberAvatar
              name={member.name}
              color={member.color}
              emoji={member.avatarEmoji ?? undefined}
              buddy={member.buddyId ?? null}
              photoUrl={member.avatarUrl}
              size="lg"
              className={cn(
                pressed ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "opacity-60",
              )}
            />
            <span className="w-full truncate text-center" aria-hidden>
              {member.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
