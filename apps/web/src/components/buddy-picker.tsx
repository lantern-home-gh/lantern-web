// buddy-picker.tsx: choosing a buddy avatar from Lantern's built-in set, or none, for a member's editor and a member's
// own in More.
"use client";

import {
  BUDDIES,
  MEMBER_PALETTE_LIGHT,
  avatarInitialColor,
  type Buddy as BuddyId,
  type MemberColor,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { Buddy } from "@/components/buddy";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** What the picker shows and what a choice does. */
export interface BuddyPickerProps {
  /** Names the group for screen readers. */
  readonly label: string;
  /** The buddy chosen so far, or null for none. */
  readonly value: BuddyId | null;
  /** The member's colour, which the buddies are drawn in. */
  readonly color: MemberColor;
  /** Takes the new choice: a buddy, or null for None. */
  readonly onChange: (buddy: BuddyId | null) => void;
  readonly disabled?: boolean;
}

/** The value None takes in the toggle group, which needs a string; no buddy is named this. */
const NONE = "none";

/**
 * Every buddy as a round button on the member's accent, and None first, one of them pressed. Each button is named for
 * its buddy, so the choice reads as "Fox, pressed".
 */
export function BuddyPicker({ label, value, color, onChange, disabled = false }: BuddyPickerProps) {
  const t = useTranslations("common.buddies");
  // The features take the avatar's glyph colour, as MemberAvatar draws them (accents are the same in both themes).
  const glyph = avatarInitialColor(MEMBER_PALETTE_LIGHT[color]);
  return (
    <ToggleGroup
      aria-label={label}
      value={[value ?? NONE]}
      disabled={disabled}
      className="flex flex-wrap justify-start gap-2"
      onValueChange={(values: unknown[]) => {
        // Base UI reports the pressed items; a tap on the pressed one sends an empty list, which keeps the choice.
        const next = values[0];
        if (typeof next !== "string" || next === (value ?? NONE)) return;
        onChange(next === NONE ? null : (next as BuddyId));
      }}
    >
      <ToggleGroupItem
        value={NONE}
        aria-label={t("none")}
        className="size-12 rounded-full aria-pressed:ring-2 aria-pressed:ring-ring"
      >
        {t("none")}
      </ToggleGroupItem>
      {BUDDIES.map((buddy) => (
        <ToggleGroupItem
          key={buddy}
          value={buddy}
          aria-label={t(buddy)}
          className="size-12 rounded-full p-1 aria-pressed:ring-2 aria-pressed:ring-ring"
          style={{ backgroundColor: `var(--member-${color}-accent)`, color: glyph }}
        >
          <Buddy buddy={buddy} color={color} className="size-full" />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
