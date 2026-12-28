// chip.tsx: a tappable pill: member filters under the header, list chips in the toolbar, and any other on/off choice
// shown as a row of pills (SPEC Sections 8.3 and 8.11). Static labels are Badge, not Chip.
"use client";

import type { MemberColor } from "@app/shared";
import { cn } from "@/lib/utils";
import type { CSSProperties, ReactNode } from "react";
import { Toggle } from "@/components/ui/toggle";

export interface ChipProps {
  readonly pressed: boolean;
  readonly onPressedChange: (pressed: boolean) => void;
  /** Something before the text, such as a MemberAvatar (size sm) or a coloured dot. */
  readonly leading?: ReactNode;
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly className?: string;
  /** Custom properties for the className to use. */
  readonly style?: CSSProperties;
  /** A member's chip: on, it takes the member's colours inverted, their ink as its fill (SPEC Section 8.2, #1192). */
  readonly color?: MemberColor;
}

/**
 * A pill that is on or off: shadcn's outline Toggle, fully round, in semibold, on the surface colour so it stands off
 * the page. On, it is inked, the text colour's fill with the page's colour for its text, as the segmented control's
 * choice is; a member's chip inverts the member's colours the same way, their ink as its fill and their pale fill as
 * its text (#1192). The pale fill alone read little darker than a chip that's off; ink and fill are the pair built for
 * text, at 4.5:1 or more on every theme, and on a dark theme the chip comes out light, as a plain one does.
 *
 * The toggle's own pressed fill, the muted surface, is nearly the surface's colour on the light themes (#F7F4EE on
 * linen's #FFFDF9), so it isn't used; and hovering keeps the chosen look, which the toggle's hover would otherwise
 * replace (#612).
 */
export function Chip({
  pressed,
  onPressedChange,
  leading,
  children,
  disabled,
  className,
  style,
  color,
}: ChipProps) {
  const memberColors =
    color === undefined
      ? undefined
      : ({
          "--chip-fill": `var(--member-${color}-fill)`,
          "--chip-ink": `var(--member-${color}-ink)`,
        } as CSSProperties);
  return (
    <Toggle
      variant="outline"
      pressed={pressed}
      onPressedChange={onPressedChange}
      disabled={disabled}
      style={{ ...memberColors, ...style }}
      className={cn(
        "gap-2 rounded-full bg-surface pr-3.5 pl-1 font-semibold",
        color === undefined
          ? "aria-pressed:border-transparent aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground aria-pressed:hover:text-background"
          : "aria-pressed:border-(--chip-ink) aria-pressed:bg-(--chip-ink) aria-pressed:text-(--chip-fill) aria-pressed:hover:bg-(--chip-ink) aria-pressed:hover:text-(--chip-fill)",
        leading === undefined && "pl-3.5",
        className,
      )}
    >
      {leading}
      {children}
    </Toggle>
  );
}
